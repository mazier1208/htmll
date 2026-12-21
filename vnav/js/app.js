// VNav – ứng dụng bản đồ & dẫn đường Việt Nam (PWA cho iPhone)

import { CATEGORIES, SOURCES } from './config.js';
import { $, $$, toast, debounce, fmtDist, fmtDur, fmtClock, fmtCoord, escapeHtml, haversine, bboxOf, fetchJSON, unlockAudio, projectOnLine, pointAlong } from './util.js';
import { store, placeId } from './store.js';
import { MapCore } from './mapcore.js';
import { searchPlaces, reverseGeocode, searchNearby, resolvePlace, enrichPlace } from './search.js';
import { parseOpeningHours, openingStatus, weekTable, plusCode, shortPlusCode } from './address.js';
import { VEHICLES, routeSpeedFeatures } from './routing.js';
import { fetchSignsInView, fetchSpeedLimitsInView } from './overpass.js';
import { Navigator, speak } from './navigation.js';
import { findRoutes } from './router/engine.js';
import { addReport, reportsAlong, flowTileUrl, trafficSummary } from './traffic.js';
import { FreeDrive } from './drive.js';
import { maneuverSVG, signDataURL, SIGN_LABELS } from './icons.js';

const maplibregl = window.maplibregl;
const core = new MapCore('map');
const map = core.map;
core.onError = msg => toast(msg, 4000);
window.vnav = { core, map, store }; // tiện gỡ lỗi

const app = {
  mode: 'browse',          // browse | search | place | list | dir | nav | drive | measure
  myPos: null, myHeading: null, myAccuracy: null,
  selected: null,
  list: null,
  pick: null,              // { index } khi chọn điểm cho bảng chỉ đường
  pickOnMap: null,
  dir: { points: [], routes: [], sel: 0, loading: false },
  measure: [],
  headingMode: false
};

// ====================================================================
//  Điểm đánh dấu
// ====================================================================
const puckEl = document.createElement('div');
puckEl.className = 'puck';
puckEl.innerHTML = '<div class="halo"></div><div class="cone"></div><div class="dot"></div>';
const puck = new maplibregl.Marker({ element: puckEl, rotationAlignment: 'map', pitchAlignment: 'map' });

const PIN_SVG = '<svg viewBox="0 0 30 42"><path d="M15 0C6.7 0 0 6.6 0 14.8 0 26 15 42 15 42s15-16 15-27.2C30 6.6 23.3 0 15 0z" fill="#ea4335"/><circle cx="15" cy="15" r="5.5" fill="#a50e0e"/></svg>';
function makePin() { const el = document.createElement('div'); el.className = 'pin drop'; el.innerHTML = PIN_SVG; return new maplibregl.Marker({ element: el, anchor: 'bottom' }); }
const pin = makePin();
let wpMarkers = [];

function updatePuck(lngLat, heading, navStyle = false) {
  puck.setLngLat(lngLat);
  if (!puck._map) puck.addTo(map);
  puckEl.classList.toggle('nav', navStyle);
  const hasH = heading != null && !isNaN(heading);
  puckEl.classList.toggle('has-heading', hasH);
  if (hasH) puck.setRotation(heading);
}

// ====================================================================
//  Định vị
// ====================================================================
let firstFix = true;
function startLocation() {
  if (!navigator.geolocation) return;
  navigator.geolocation.watchPosition(p => {
    app.myPos = [p.coords.longitude, p.coords.latitude];
    app.myAccuracy = p.coords.accuracy;
    if (p.coords.heading != null && !isNaN(p.coords.heading) && p.coords.speed > 1) app.myHeading = p.coords.heading;
    if (app.mode !== 'nav' && app.mode !== 'drive') updatePuck(app.myPos, app.myHeading);
    if (firstFix) {
      firstFix = false;
      if (!store.lastView && !location.hash) map.jumpTo({ center: app.myPos, zoom: 15 });
    }
    // Cập nhật "Vị trí của bạn" trong bảng chỉ đường
    const me = app.dir.points.find(p => p?.me);
    if (me) me.lngLat = app.myPos;
  }, err => {
    if (err.code === 1) console.info('Người dùng từ chối định vị');
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}

function myPlace() {
  return app.myPos ? { name: 'Vị trí của bạn', lngLat: app.myPos, me: true } : null;
}

function onDeviceOrientation(e) {
  const h = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
  if (h == null) return;
  app.myHeading = h;
  if (app.mode !== 'nav' && app.mode !== 'drive' && app.myPos) updatePuck(app.myPos, h);
  if (app.headingMode) map.rotateTo(h, { duration: 150 });
}
async function enableCompass() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') return false;
    }
    window.addEventListener('deviceorientation', onDeviceOrientation, true);
    return true;
  } catch { return false; }
}

$('#btnLocate').addEventListener('click', async () => {
  unlockAudio();
  if (!app.myPos) {
    toast('Đang xác định vị trí… Hãy cho phép truy cập vị trí.');
    navigator.geolocation?.getCurrentPosition(p => {
      app.myPos = [p.coords.longitude, p.coords.latitude];
      updatePuck(app.myPos, null);
      map.flyTo({ center: app.myPos, zoom: 16 });
    }, () => toast('Không lấy được vị trí. Kiểm tra quyền Vị trí trong Cài đặt > Safari.'), { enableHighAccuracy: true, timeout: 15000 });
    return;
  }
  const centered = haversine([map.getCenter().lng, map.getCenter().lat], app.myPos) < 30;
  const btn = $('#btnLocate');
  if (centered && !app.headingMode) {
    const ok = await enableCompass();
    if (ok) { app.headingMode = true; btn.classList.add('heading'); toast('Chế độ la bàn: bản đồ xoay theo hướng điện thoại'); }
  } else if (app.headingMode) {
    app.headingMode = false; btn.classList.remove('heading');
    map.easeTo({ bearing: 0 });
  } else {
    map.flyTo({ center: app.myPos, zoom: Math.max(map.getZoom(), 16) });
    btn.classList.add('active');
  }
});
map.on('dragstart', () => {
  $('#btnLocate').classList.remove('active');
  if (app.headingMode) { app.headingMode = false; $('#btnLocate').classList.remove('heading'); }
});

// ====================================================================
//  Bottom sheet
// ====================================================================
const sheet = {
  el: $('#sheet'), body: $('#sheetBody'), onClose: null,
  open(html, { peek = 260, full = false, onClose = null } = {}) {
    this.body.innerHTML = html;
    this.body.scrollTop = 0;
    this.el.style.setProperty('--peek', peek + 'px');
    this.el.classList.remove('hidden');
    this.el.classList.toggle('full', full);
    this.onClose = onClose;
    document.body.classList.add('sheet-open');
    document.body.classList.toggle('sheet-full', full);
    this.peekH = peek;
  },
  setFull(f) { this.el.classList.toggle('full', f); document.body.classList.toggle('sheet-full', f); },
  close(silent = false) {
    if (this.el.classList.contains('hidden')) return;
    this.el.classList.add('hidden');
    document.body.classList.remove('sheet-open', 'sheet-full');
    const cb = this.onClose; this.onClose = null;
    if (!silent) cb?.();
  },
  get isOpen() { return !this.el.classList.contains('hidden'); }
};
(function sheetDrag() {
  let y0 = null, base = 0, moved = 0;
  const el = sheet.el;
  el.addEventListener('pointerdown', e => {
    if (e.target.closest('button, a, input, select, label')) return;
    const full = el.classList.contains('full');
    if (full && !e.target.closest('.grip') && sheet.body.scrollTop > 0) return;
    if (full && !e.target.closest('.grip, .place-head')) return;
    y0 = e.clientY; moved = 0;
    const h = el.getBoundingClientRect().height;
    base = full ? 0 : h - sheet.peekH;
    el.classList.add('dragging');
  });
  window.addEventListener('pointermove', e => {
    if (y0 == null) return;
    moved = e.clientY - y0;
    el.style.transform = `translateY(${Math.max(0, base + moved)}px)`;
  });
  window.addEventListener('pointerup', () => {
    if (y0 == null) return;
    y0 = null;
    el.classList.remove('dragging');
    el.style.transform = '';
    const full = el.classList.contains('full');
    if (moved < -50) sheet.setFull(true);
    else if (moved > 60) {
      if (full) sheet.setFull(false);
      else if (app.mode !== 'dir') { sheet.close(); }
    }
  });
  $('#sheetGrip').addEventListener('click', () => sheet.setFull(!el.classList.contains('full')));
})();

// ====================================================================
//  Chế độ giao diện
// ====================================================================
function setMode(m) {
  app.mode = m;
  document.body.classList.remove('mode-dir', 'mode-nav', 'mode-drive', 'mode-measure', 'search-mode');
  if (m === 'dir') document.body.classList.add('mode-dir');
  if (m === 'nav') document.body.classList.add('mode-nav');
  if (m === 'drive') document.body.classList.add('mode-drive');
  if (m === 'measure') document.body.classList.add('mode-measure');
  if (m === 'search') document.body.classList.add('search-mode');
  $('#searchPanel').classList.toggle('hidden', m !== 'search');
  $('#dirPanel').classList.toggle('hidden', m !== 'dir');
  $('#navUI').classList.toggle('hidden', m !== 'nav');
  $('#driveUI').classList.toggle('hidden', m !== 'drive');
  $('#measureBar').classList.toggle('hidden', m !== 'measure');
  $('#btnMenu').classList.toggle('hidden', m === 'search');
  $('#btnSearchBack').classList.toggle('hidden', m !== 'search');
}

// ====================================================================
//  Danh mục (chips)
// ====================================================================
const chipsEl = $('#chips');
chipsEl.innerHTML = CATEGORIES.map(c => `<button class="chip" data-cat="${c.id}">${c.icon} ${c.label}</button>`).join('');
chipsEl.addEventListener('click', e => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  const cat = CATEGORIES.find(c => c.id === b.dataset.cat);
  runCategory(cat);
});

async function runCategory(cat, center) {
  center = center || [map.getCenter().lng, map.getCenter().lat];
  $$('.chip').forEach(c => c.classList.toggle('on', c.dataset.cat === cat.id));
  setMode('list');
  sheet.open(`<div class="place-head"><h2>${cat.icon} ${cat.label} gần đây</h2></div><div class="spinner"></div>`, { peek: 300, onClose: clearList });
  try {
    const r = map.getZoom() > 15 ? 1500 : map.getZoom() > 13 ? 3000 : 6000;
    const items = await searchNearby(cat, center, r);
    showList(`${cat.icon} ${cat.label} gần đây`, items, cat.icon);
  } catch (e) {
    sheet.open(`<div class="place-head"><h2>${cat.label}</h2></div><div class="empty">Không tải được dữ liệu. Thử lại sau.</div>`, { peek: 200, onClose: clearList });
  }
}

function clearList() {
  core.setData('pois', null);
  $$('.chip').forEach(c => c.classList.remove('on'));
  app.list = null;
  if (app.mode === 'list') setMode('browse');
}

function showList(title, items, icon = '📍', fit = true) {
  app.list = items; app.listTitle = title; app.listIcon = icon;
  core.setData('pois', { type: 'FeatureCollection', features: items.map((p, i) => ({ type: 'Feature', properties: { i, name: p.name }, geometry: { type: 'Point', coordinates: p.lngLat } })) });
  if (items.length && fit) {
    const b = bboxOf(items.slice(0, 25).map(p => p.lngLat));
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 130, bottom: 320, left: 40, right: 40 }, maxZoom: 16 });
  }
  const html = `<div class="place-head"><h2>${escapeHtml(title)}</h2><div class="cat">${items.length} kết quả</div></div>
    ${items.length ? items.map((p, i) => placeItem(p, icon, `data-li="${i}"`)).join('') : '<div class="empty">Không tìm thấy kết quả nào quanh đây.</div>'}`;
  sheet.open(html, { peek: 300, onClose: clearList });
  sheet.body.onclick = e => {
    const it = e.target.closest('[data-li]');
    if (it) selectPlace(items[+it.dataset.li], { keepList: true });
  };
}

function placeItem(p, icon, attrs = '') {
  const sub = [p.category, p.address].filter(Boolean).join(' · ');
  return `<button class="item" ${attrs}><div class="ico">${icon}</div><div class="txt"><div class="t1">${escapeHtml(p.name)}</div><div class="t2">${escapeHtml(sub)}</div></div>${p.distance != null ? `<div class="dist">${fmtDist(p.distance)}</div>` : ''}</button>`;
}

// ====================================================================
//  Tìm kiếm
// ====================================================================
const qEl = $('#q');
let searchCtl;

function enterSearch(pickIndex = null) {
  if (sheet.isOpen) sheet.close(pickIndex != null);
  app.pick = pickIndex != null ? { index: pickIndex } : null;
  app.prevMode = app.mode === 'search' ? app.prevMode : app.mode;
  setMode('search');
  if (pickIndex != null) {
    $('#topbar').classList.remove('hidden');
    qEl.placeholder = pickIndex === 0 ? 'Chọn điểm xuất phát' : 'Chọn điểm đến';
  } else qEl.placeholder = 'Tìm địa điểm, địa chỉ, toạ độ…';
  qEl.focus();
  renderQuick();
  if (!qEl.value) renderRecent();
}

function exitSearch() {
  qEl.blur();
  const back = app.pick ? 'dir' : (app.prevMode && app.prevMode !== 'search' ? app.prevMode : 'browse');
  app.pick = null;
  qEl.value = ''; $('#btnClear').classList.add('hidden');
  setMode(['search', 'place', 'list'].includes(back) ? 'browse' : back);
  if (back === 'dir' && app.dir.routes.length && !sheet.isOpen) renderRoutesSheet();
}

qEl.addEventListener('focus', () => { if (app.mode !== 'search') enterSearch(); });
$('#btnSearchBack').addEventListener('click', exitSearch);
$('#btnClear').addEventListener('click', () => { qEl.value = ''; $('#btnClear').classList.add('hidden'); renderRecent(); qEl.focus(); });

const doSearch = debounce(async (q) => {
  searchCtl?.abort(); searchCtl = new AbortController();
  $('#results').innerHTML = '<div class="spinner"></div>';
  try {
    const near = app.myPos || [map.getCenter().lng, map.getCenter().lat];
    const res = await searchPlaces(q, near, searchCtl.signal);
    if (qEl.value.trim() !== q) return;
    app.searchResults = res;
    $('#results').innerHTML = res.length
      ? `<div class="section-title">Kết quả</div>` + res.map((p, i) => placeItem(p, '📍', `data-sr="${i}"`)).join('')
      : `<div class="empty">Không tìm thấy “${escapeHtml(q)}”.<br>Thử nhập địa chỉ đầy đủ hơn, ví dụ: “35 Tràng Tiền, Hoàn Kiếm, Hà Nội”.</div>`;
  } catch (e) {
    if (e.name !== 'AbortError') $('#results').innerHTML = '<div class="empty">Lỗi kết nối khi tìm kiếm.</div>';
  }
}, 320);

qEl.addEventListener('input', () => {
  const q = qEl.value.trim();
  $('#btnClear').classList.toggle('hidden', !q);
  if (q.length < 2) { renderRecent(); return; }
  doSearch(q);
});
qEl.addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const first = app.searchResults?.[0];
    if (first && qEl.value.trim()) choosePlace(first);
  }
});

function renderQuick() {
  const h = store.places.home, w = store.places.work;
  const btns = [];
  if (app.pick) {
    btns.push(`<button class="qbtn" data-q="me">📍 Vị trí của bạn</button>`);
    btns.push(`<button class="qbtn" data-q="map">🗺️ Chọn trên bản đồ</button>`);
  }
  btns.push(`<button class="qbtn" data-q="home">🏠 ${h ? 'Nhà' : 'Đặt Nhà'}</button>`);
  btns.push(`<button class="qbtn" data-q="work">💼 ${w ? 'Công ty' : 'Đặt Công ty'}</button>`);
  if (!app.pick) CATEGORIES.slice(0, 6).forEach(c => btns.push(`<button class="qbtn" data-q="cat:${c.id}">${c.icon} ${c.label}</button>`));
  $('#quickPlaces').innerHTML = btns.join('');
}
$('#quickPlaces').addEventListener('click', e => {
  const b = e.target.closest('[data-q]');
  if (!b) return;
  const k = b.dataset.q;
  if (k === 'me') { const m = myPlace(); if (m) choosePlace(m); else toast('Chưa xác định được vị trí của bạn'); }
  else if (k === 'map') {
    const idx = app.pick.index;
    exitSearch();
    app.pickOnMap = { index: idx };
    toast('Chạm vào bản đồ để chọn điểm', 3500);
  }
  else if (k === 'home' || k === 'work') {
    const p = store.places[k];
    if (p) choosePlace(p);
    else { toast(`Tìm một địa điểm rồi chọn “Đặt làm ${k === 'home' ? 'Nhà' : 'Công ty'}”`); qEl.focus(); }
  }
  else if (k.startsWith('cat:')) { exitSearch(); runCategory(CATEGORIES.find(c => c.id === k.slice(4))); }
});

function renderRecent() {
  const saved = store.places.saved.slice(0, 5);
  const hist = store.history.slice(0, 15);
  let html = '';
  if (saved.length) html += `<div class="section-title">Đã lưu</div>` + saved.map((p, i) => placeItem(p, '⭐', `data-sv="${i}"`)).join('');
  if (hist.length) html += `<div class="section-title">Gần đây <button id="btnClearHist">Xoá</button></div>` + hist.map((p, i) => placeItem(p, '🕘', `data-hi="${i}"`)).join('');
  if (!html) html = `<div class="empty">Nhập tên địa điểm, địa chỉ hoặc toạ độ (vd: 21.0285, 105.8542)</div>`;
  $('#results').innerHTML = html;
}

$('#results').addEventListener('click', e => {
  if (e.target.id === 'btnClearHist') { store.clearHistory(); renderRecent(); return; }
  const b = e.target.closest('[data-sr],[data-sv],[data-hi]');
  if (!b) return;
  const p = b.dataset.sr != null ? app.searchResults[+b.dataset.sr]
    : b.dataset.sv != null ? store.places.saved[+b.dataset.sv] : store.history[+b.dataset.hi];
  choosePlace(p);
});

async function choosePlace(p) {
  if (!p.lngLat && p.ref) {
    try { p = await resolvePlace(p); }
    catch (e) { toast('Không lấy được toạ độ địa điểm, thử lại sau'); return; }
  }
  if (!p.me) store.addHistory(stripPlace(p));
  if (app.pick) {
    const idx = app.pick.index;
    exitSearch();
    setDirPoint(idx, p);
    return;
  }
  exitSearch();
  selectPlace(p);
}

function stripPlace(p) {
  const { name, address, fullAddress, category, lngLat, osm, ref, phone, website, hours } = p;
  return { name, address, fullAddress, category, lngLat, osm, ref, phone, website, hours };
}

// Tìm bằng giọng nói
(function voiceSearch() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $('#btnMic').classList.add('hidden'); return; }
  $('#btnMic').addEventListener('click', () => {
    const r = new SR();
    r.lang = 'vi-VN'; r.interimResults = false; r.maxAlternatives = 1;
    r.onresult = e => {
      const t = e.results[0][0].transcript;
      if (app.mode !== 'search') enterSearch();
      qEl.value = t; qEl.dispatchEvent(new Event('input'));
    };
    r.onerror = () => toast('Không nhận được giọng nói');
    toast('Hãy nói tên địa điểm…');
    r.start();
  });
})();

// ====================================================================
//  Chi tiết địa điểm
// ====================================================================
function selectPlace(p, { keepList = false, fly = true } = {}) {
  app.selected = p;
  if (!keepList) { core.setData('pois', null); app.list = null; }
  if (app.mode !== 'dir') setMode('place');
  pin.setLngLat(p.lngLat).addTo(map);
  pin.getElement().classList.remove('drop'); void pin.getElement().offsetWidth; pin.getElement().classList.add('drop');
  if (fly) {
    const h = map.getContainer().clientHeight;
    map.flyTo({ center: p.lngLat, zoom: Math.max(map.getZoom(), 16), padding: { bottom: Math.min(300, h * 0.35), top: 0, left: 0, right: 0 }, speed: 1.6 });
  }
  p._fromList = keepList;
  renderPlace(p);
  loadPlaceDetails(p);
}

// Tải thêm chi tiết (địa chỉ đầy đủ, giờ mở cửa, liên hệ, ảnh, Wikipedia) rồi cập nhật bảng
async function loadPlaceDetails(p) {
  p._loading = true;
  const elev = fetchJSON(`${SOURCES.weather.replace('forecast', 'elevation')}?latitude=${p.lngLat[1]}&longitude=${p.lngLat[0]}`, { timeout: 6000 })
    .then(j => { if (j.elevation) p.elevation = Math.round(j.elevation[0]); }).catch(() => {});
  try {
    const extra = await enrichPlace(p);
    for (const [k, v] of Object.entries(extra)) if (v != null && v !== '' && (p[k] == null || p[k] === '' || k === 'fullAddress' && extra.addressSource)) p[k] = v;
    if (p.type === 'coord' && extra.fullAddress && p.name === 'Vị trí đã ghim') p.address = extra.fullAddress;
  } catch (e) { console.warn(e); }
  await elev;
  p._loading = false;
  if (app.selected === p) renderPlace(p, { update: true });
}

const telLinks = v => v.split(/[;,]/).map(x => x.trim()).filter(Boolean).map(x => `<a href="tel:${escapeHtml(x.replace(/[^\d+]/g, ''))}">${escapeHtml(x)}</a>`).join('<br>');
const urlHref = u => /^https?:\/\//i.test(u) ? u : 'https://' + u;

function renderPlace(p, { update = false } = {}) {
  const fromList = p._fromList;
  const dist = app.myPos ? haversine(app.myPos, p.lngLat) : null;
  const saved = store.isSaved(p);
  const week = parseOpeningHours(p.hours);
  const st = openingStatus(week);
  const sub = [p.category, dist != null ? fmtDist(dist) : ''].filter(Boolean).join(' · ');
  const addr = p.fullAddress || p.address || '';
  const pc = plusCode(p.lngLat[1], p.lngLat[0]);
  const pcLocal = [p.ward, p.city].filter(Boolean).join(', ') || (addr.split(',').slice(-2).join(',').trim());
  const rows = [];
  if (addr) rows.push(['📍', `<div class="addr-full">${escapeHtml(addr)}</div>${p.postcode ? `<small class="muted">Mã bưu chính: ${escapeHtml(p.postcode)}</small><br>` : ''}<button class="link" data-act="copyaddr">Sao chép địa chỉ</button>${p.addressSource ? ` <small class="muted">· Nguồn: ${escapeHtml(p.addressSource)}</small>` : ''}`]);
  else if (p._loading) rows.push(['📍', '<span class="muted">Đang tìm địa chỉ…</span>']);
  if (p.hours) {
    rows.push(['🕒', week
      ? `<details class="hours"><summary>${st ? `<b class="${st.open ? 'open' : 'closed'}">${st.open ? 'Đang mở cửa' : 'Đã đóng cửa'}</b> · ${escapeHtml(st.text)}` : 'Giờ mở cửa'}</summary>
          <table>${weekTable(week).map((r, i) => `<tr class="${i === (new Date().getDay() + 6) % 7 ? 'today' : ''}"><td>${r.day}</td><td>${r.text}</td></tr>`).join('')}</table></details>`
      : escapeHtml(p.hours)]);
  }
  if (p.phone) rows.push(['📞', telLinks(p.phone)]);
  if (p.website) rows.push(['🌐', `<a href="${escapeHtml(urlHref(p.website))}" target="_blank" rel="noopener">${escapeHtml(p.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>`]);
  if (p.email) rows.push(['✉️', `<a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a>`]);
  if (p.facebook) rows.push(['📘', `<a href="${escapeHtml(urlHref(p.facebook.includes('facebook.com') ? p.facebook : 'facebook.com/' + p.facebook))}" target="_blank" rel="noopener">Facebook</a>`]);
  for (const [ico, txt] of p.extraRows || []) rows.push([ico, escapeHtml(txt)]);
  rows.push(['➕', `<b>${shortPlusCode(pc)}</b> ${escapeHtml(pcLocal)} <button class="link" data-act="copypc">Sao chép</button><br><small class="muted">Plus Code – dùng được trên Google Maps</small>`]);
  rows.push(['🧭', `${fmtCoord(p.lngLat)} <button class="link" data-act="copy">Sao chép</button>`]);
  if (p.elevation != null) rows.push(['⛰️', `Độ cao: ${p.elevation} m so với mực nước biển`]);
  if (p.osm) rows.push(['🗺️', `<a href="https://www.openstreetmap.org/${{ N: 'node', W: 'way', R: 'relation' }[p.osm[0]]}/${p.osm.slice(1)}" target="_blank" rel="noopener">Xem / bổ sung thông tin trên OpenStreetMap</a>`]);

  const wiki = p.wiki ? `<div class="wiki"><p>${escapeHtml(p.wiki.extract.length > 420 ? p.wiki.extract.slice(0, 400).replace(/\s\S*$/, '') + '…' : p.wiki.extract)}</p>${p.wiki.url ? `<a href="${escapeHtml(p.wiki.url)}" target="_blank" rel="noopener">Đọc thêm trên Wikipedia${p.wiki.lang !== 'vi' ? ' (tiếng Anh)' : ''}</a>` : ''}</div>` : '';
  const photo = p.photo ? `<div class="place-photo"><img src="${escapeHtml(p.photo)}" alt="" loading="lazy" onerror="this.parentNode.remove()"></div>` : '';

  const html = `
    <div class="place-head"><h2>${escapeHtml(p.name)}</h2>${sub ? `<div class="cat">${escapeHtml(sub)}</div>` : ''}
      ${st ? `<div class="ohs"><b class="${st.open ? 'open' : 'closed'}">${st.open ? 'Đang mở cửa' : 'Đã đóng cửa'}</b> · ${escapeHtml(st.text)}</div>` : ''}
      ${addr && p.type !== 'coord' ? `<div class="addr">${escapeHtml(addr)}</div>` : ''}</div>
    <div class="actions">
      <button class="pill primary" data-act="dir"><svg viewBox="0 0 24 24"><path d="M12 2l10 10-10 10L2 12z"/></svg>Chỉ đường</button>
      ${app.myPos ? '<button class="pill green" data-act="go"><svg viewBox="0 0 24 24"><path d="M12 2l7 19-7-4-7 4z"/></svg>Bắt đầu</button>' : ''}
      ${p.phone ? `<a class="pill" href="tel:${escapeHtml(p.phone.split(/[;,]/)[0].replace(/[^\d+]/g, ''))}">📞 Gọi</a>` : ''}
      <button class="pill" data-act="save">${saved ? '★ Đã lưu' : '☆ Lưu'}</button>
      <button class="pill" data-act="share">Chia sẻ</button>
      <button class="pill" data-act="near">Tìm quanh đây</button>
      <button class="pill" data-act="home">Đặt làm Nhà</button>
      <button class="pill" data-act="work">Đặt làm Công ty</button>
      ${fromList ? '<button class="pill" data-act="back">‹ Danh sách</button>' : ''}
    </div>
    ${photo}
    <div class="info-list">${rows.map(r => `<div class="info-row"><div class="k">${r[0]}</div><div class="v">${r[1]}</div></div>`).join('')}</div>
    ${wiki}`;
  if (update && sheet.isOpen) {
    const top = sheet.body.scrollTop;
    sheet.body.innerHTML = html;
    sheet.body.scrollTop = top;
  } else {
    sheet.open(html, { peek: 214, onClose: () => {
      pin.remove(); app.selected = null;
      if (fromList && app.list) { setMode('list'); showList(app.listTitle, app.list, app.listIcon, false); }
      else if (app.mode === 'place') setMode('browse');
    } });
  }
  sheet.body.onclick = e => {
    const a = e.target.closest('[data-act]');
    if (!a) return;
    placeAction(a.dataset.act, p, a);
  };
}

async function placeAction(act, p, btn) {
  switch (act) {
    case 'dir': openDirections(p); break;
    case 'go': await openDirections(p); if (app.dir.routes.length && app.dir.points[0]?.me) startNav(false); break;
    case 'save': { const s = store.toggleSaved(stripPlace(p)); btn.textContent = s ? '★ Đã lưu' : '☆ Lưu'; toast(s ? 'Đã lưu địa điểm' : 'Đã bỏ lưu'); break; }
    case 'share': sharePlace(p); break;
    case 'copy': copyText(fmtCoord(p.lngLat)); break;
    case 'copyaddr': copyText(`${p.type === 'coord' ? '' : p.name + ', '}${p.fullAddress || p.address || ''}`); break;
    case 'copypc': copyText(plusCode(p.lngLat[1], p.lngLat[0])); break;
    case 'near': openNearbyPicker(p.lngLat); break;
    case 'home': store.setHome(stripPlace(p)); toast('Đã đặt làm Nhà'); break;
    case 'work': store.setWork(stripPlace(p)); toast('Đã đặt làm Công ty'); break;
    case 'back': sheet.close(); break;
  }
}

function openNearbyPicker(center) {
  sheet.open(`<div class="place-head"><h2>Tìm quanh đây</h2></div>` +
    CATEGORIES.map(c => `<button class="item" data-nc="${c.id}"><div class="ico">${c.icon}</div><div class="txt"><div class="t1">${c.label}</div></div></button>`).join(''), { peek: 360 });
  sheet.body.onclick = e => {
    const b = e.target.closest('[data-nc]');
    if (b) runCategory(CATEGORIES.find(c => c.id === b.dataset.nc), center);
  };
}

function shareUrl(p) {
  return `${location.origin}${location.pathname}#p=${p.lngLat[1].toFixed(6)},${p.lngLat[0].toFixed(6)},${encodeURIComponent(p.name || '')}`;
}
async function sharePlace(p) {
  const url = shareUrl(p);
  const text = `${p.name}${p.address ? ' – ' + p.address : ''}`;
  if (navigator.share) { try { await navigator.share({ title: p.name, text, url }); } catch { /* huỷ */ } }
  else copyText(url);
}
function copyText(t) {
  navigator.clipboard?.writeText(t).then(() => toast('Đã sao chép')).catch(() => toast(t, 5000));
}

// ====================================================================
//  Chỉ đường
// ====================================================================
async function openDirections(dest) {
  const from = myPlace();
  app.dir.points = [from, dest || null];
  app.dir.sel = 0;
  pin.remove();
  setMode('dir');
  renderDirFields();
  renderVehicles();
  if (!from) toast('Chưa có vị trí của bạn – hãy chọn điểm xuất phát');
  await computeRoutes();
}

function setDirPoint(i, p) {
  app.dir.points[i] = p;
  setMode('dir');
  renderDirFields();
  computeRoutes();
}

function renderDirFields() {
  const pts = app.dir.points;
  $('#dirFields').innerHTML = pts.map((p, i) => {
    const cls = i === 0 ? '' : i === pts.length - 1 ? 'end' : 'stop';
    const ph = i === 0 ? 'Chọn điểm xuất phát' : i === pts.length - 1 ? 'Chọn điểm đến' : 'Điểm dừng';
    return `<div class="dfield" data-fi="${i}"><span class="dot ${cls}"></span><span class="lbl ${p ? '' : 'ph'}">${escapeHtml(p ? p.name : ph)}</span>${i > 0 && i < pts.length - 1 ? `<button class="rm" data-rm="${i}">✕</button>` : ''}</div>`;
  }).join('');
  $('#btnAddStop').classList.toggle('hidden', pts.length >= 5);
}
$('#dirFields').addEventListener('click', e => {
  const rm = e.target.closest('[data-rm]');
  if (rm) { app.dir.points.splice(+rm.dataset.rm, 1); renderDirFields(); computeRoutes(); return; }
  const f = e.target.closest('[data-fi]');
  if (f) enterSearch(+f.dataset.fi);
});
$('#btnSwap').addEventListener('click', () => { app.dir.points.reverse(); renderDirFields(); computeRoutes(); });
$('#btnAddStop').addEventListener('click', () => {
  const pts = app.dir.points;
  pts.splice(pts.length - 1, 0, null);
  renderDirFields();
  enterSearch(pts.length - 2);
});
$('#btnDirBack').addEventListener('click', closeDirections);
$('#btnRouteOpts').addEventListener('click', openRouteOptions);

function closeDirections() {
  core.setData('route', null); core.setData('route-alt', null); core.setData('route-signs', null);
  wpMarkers.forEach(m => m.remove()); wpMarkers = [];
  app.dir.routes = [];
  sheet.close(true);
  setMode('browse');
}

function renderVehicles() {
  const v = store.s.vehicle;
  $('#vehicles').innerHTML = Object.entries(VEHICLES).map(([k, x]) => {
    const r = app.dir.routesBy?.[k];
    return `<button class="veh ${k === v ? 'on' : ''}" data-veh="${k}">${x.icon} ${x.label}${r ? ` <small>${fmtDur(r.duration)}</small>` : ''}</button>`;
  }).join('');
}
$('#vehicles').addEventListener('click', e => {
  const b = e.target.closest('[data-veh]');
  if (!b) return;
  store.set('vehicle', b.dataset.veh);
  renderVehicles();
  computeRoutes();
});

let routeCtl;
async function computeRoutes() {
  const pts = app.dir.points;
  drawWaypoints();
  if (pts.some(p => !p)) { sheet.close(true); core.setData('route', null); core.setData('route-alt', null); return; }
  routeCtl?.abort(); routeCtl = new AbortController();
  const vehicle = store.s.vehicle;
  sheet.open(`<div class="spinner"></div><div class="empty" style="padding-top:0" id="routeProgress">Đang tìm đường…</div>`, { peek: 200 });
  try {
    const routes = await findRoutes(pts.map(p => p.lngLat), vehicle, routeOpts({
      signal: routeCtl.signal,
      onProgress: t => { const el = document.getElementById('routeProgress'); if (el) el.textContent = t; }
    }));
    app.dir.routes = routes;
    app.dir.sel = 0;
    app.dir.routesBy = { ...(app.dir.routesBy || {}), [vehicle]: routes[0] };
    renderVehicles();
    drawRoutes(true);
    renderRoutesSheet();
  } catch (e) {
    if (e.name === 'AbortError') return;
    console.error(e);
    sheet.open(`<div class="empty">Không tìm thấy đường đi phù hợp.<br><small>${escapeHtml(e.message || '')}</small></div>`, { peek: 180 });
    core.setData('route', null); core.setData('route-alt', null);
  }
}

function routeOpts(extra = {}) {
  const s = store.s;
  return {
    engine: s.routeEngine, mode: s.routePref, traffic: s.traffic, tomtomKey: s.tomtomKey,
    avoidHighway: s.avoidHighway, avoidToll: s.avoidToll, avoidFerry: s.avoidFerry, ...extra
  };
}

// Tách tuyến thành các đoạn theo mức độ tắc để tô màu (xanh / cam / đỏ)
function routeFeatures(r) {
  const c = r.congestion;
  if (!c?.length) return [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: r.coords } }];
  const out = [];
  let start = 0;
  for (let i = 1; i <= c.length; i++) {
    if (i === c.length || c[i] !== c[start]) {
      out.push({ type: 'Feature', properties: { congestion: c[start] }, geometry: { type: 'LineString', coordinates: r.coords.slice(start, i + 1) } });
      start = i;
    }
  }
  return out;
}
function drawRouteLine(r) {
  core.setData('route', { type: 'FeatureCollection', features: routeFeatures(r) });
}

function drawWaypoints() {
  wpMarkers.forEach(m => m.remove());
  wpMarkers = [];
  app.dir.points.forEach((p, i, arr) => {
    if (!p || p.me) return;
    if (i === arr.length - 1) { const m = makePin(); m.setLngLat(p.lngLat).addTo(map); wpMarkers.push(m); return; }
    const el = document.createElement('div'); el.className = 'wp' + (i === 0 ? ' start' : '');
    wpMarkers.push(new maplibregl.Marker({ element: el }).setLngLat(p.lngLat).addTo(map));
  });
}

function drawRoutes(fit) {
  const { routes, sel } = app.dir;
  const r = routes[sel];
  if (!r) return;
  drawRouteLine(r);
  core.setData('route-alt', { type: 'FeatureCollection', features: routes.map((x, i) => i === sel ? null : { type: 'Feature', properties: { idx: i }, geometry: { type: 'LineString', coordinates: x.coords } }).filter(Boolean) });
  if (store.s.speedLimits) core.setData('speedlimits', { type: 'FeatureCollection', features: routeSpeedFeatures(r) });
  if (fit) fitRoute(r.coords);
}

function fitRoute(coords) {
  const b = bboxOf(coords);
  const top = ($('#dirPanel').offsetHeight || 150) + 30;
  const h = map.getContainer().clientHeight;
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top, bottom: Math.min(h * 0.42, 340), left: 40, right: 60 }, duration: 800, maxZoom: 17, pitch: 0, bearing: 0 });
}

function renderRoutesSheet() {
  const { routes, sel } = app.dir;
  const r = routes[sel];
  const now = Date.now();
  const cards = routes.map((x, i) => {
    const badges = [];
    if (i === 0) badges.push(`<span class="badge">${x.mode === 'shortest' ? 'Ngắn nhất' : 'Nhanh nhất'}</span>`);
    const failed = x.avoidFailed || [];
    const AV = { toll: 'trạm thu phí', ferry: 'phà', motorway: 'cao tốc' };
    failed.forEach(k => badges.push(`<span class="badge jam">⚠ Không tránh được ${AV[k]} – không có đường khác</span>`));
    if (x.flags.toll && !failed.includes('toll')) badges.push(`<span class="badge warn">Có thu phí${x.tollBooths ? ` (${x.tollBooths} trạm)` : ''}</span>`);
    if (x.flags.motorway && !failed.includes('motorway')) badges.push('<span class="badge">Đi cao tốc</span>');
    if (x.flags.ferry && !failed.includes('ferry')) badges.push('<span class="badge warn">⛴️ Có phà</span>');
    if (x.excluded.includes('toll')) badges.push('<span class="badge ok">Tránh thu phí</span>');
    if (x.excluded.includes('ferry')) badges.push('<span class="badge ok">Tránh phà</span>');
    if (x.excluded.includes('motorway')) badges.push('<span class="badge">Tránh cao tốc</span>');
    else if (x.vehicle === 'motorbike' && x.flags.motorway) badges.push('<span class="badge warn">⚠ Có đoạn cao tốc – xe máy không được đi</span>');
    const lim = [...new Set(x.maxspeed.filter(Boolean))];
    if (lim.length) badges.push(`<span class="badge cam">Tốc độ tối đa ${Math.min(...lim)}–${Math.max(...lim)} km/h</span>`);
    return `<button class="route-card ${i === sel ? 'sel' : ''}" data-ri="${i}">
      <div class="rmain"><div class="rtime">${fmtDur(x.duration)} <span style="color:var(--fg2);font-weight:400;font-size:15px">(${fmtDist(x.distance)})</span></div>
      <div class="rsub">${x.via.length ? 'Qua ' + escapeHtml(x.via.join(', ')) : ''} · Đến lúc ${fmtClock(new Date(now + x.duration * 1000))}</div>
      ${trafficLine(x)}
      <div class="badges">${badges.join('')}</div></div></button>`;
  }).join('');
  const jams = (r.jams || []).map(j => `<button class="jam-item ${j.level}" data-sl="${j.point.join(',')}"><span class="jdot"></span><span>${j.level === 'jam' ? 'Tắc đường' : 'Đông xe, đi chậm'}${j.name ? ' – ' + escapeHtml(j.name) : ''}<small>Cách điểm đi ${fmtDist(j.startAlong)} · dài ${fmtDist(j.length)}${j.delay >= 30 ? ` · chậm ~${fmtDur(j.delay)}` : ''}</small></span></button>`).join('');
  const steps = r.steps.map(s => `<button class="step" data-sl="${s.location.join(',')}"><div class="sico">${maneuverSVG(s.type, s.modifier, 26)}</div><div class="stxt">${escapeHtml(s.text)}<div class="sdist">${s.distance ? fmtDist(s.distance) : ''}</div></div></button>`).join('');
  const html = `<div class="routes">${cards}</div>
    <div class="route-go">
      <button class="pill primary" data-act="nav" ${app.dir.points[0]?.me ? '' : 'disabled style="opacity:.5"'}><svg viewBox="0 0 24 24"><path d="M12 2l7 19-7-4-7 4z"/></svg>Bắt đầu</button>
      <button class="pill" data-act="sim">▶ Mô phỏng</button>
      <button class="pill" data-act="steps">☰ Các bước</button>
    </div>
    ${jams ? `<div class="section-title">Tình trạng giao thông trên tuyến</div><div class="jam-list">${jams}</div>` : ''}
    <div class="section-title">Hướng dẫn chi tiết · ${r.steps.length} bước</div>
    <div class="steps">${steps}</div>
    <div class="note">${routeNote(r)} Luôn tuân thủ biển báo và hướng dẫn của CSGT.</div>`;
  const peek = Math.min(130 + routes.length * 74, 380);
  sheet.open(html, { peek });
  sheet.body.onclick = e => {
    const c = e.target.closest('[data-ri]');
    if (c) { app.dir.sel = +c.dataset.ri; drawRoutes(false); renderRoutesSheet(); return; }
    const a = e.target.closest('[data-act]');
    if (a?.dataset.act === 'nav') { if (!app.dir.points[0]?.me) { toast('Dẫn đường thực chỉ bắt đầu từ vị trí của bạn. Dùng “Mô phỏng” để xem trước.'); return; } startNav(false); }
    if (a?.dataset.act === 'sim') startNav(true);
    if (a?.dataset.act === 'steps') sheet.setFull(true);
    const st = e.target.closest('[data-sl]');
    if (st) { const [x, y] = st.dataset.sl.split(',').map(Number); sheet.setFull(false); map.flyTo({ center: [x, y], zoom: 17.5 }); }
  };
}

function trafficLine(x) {
  if (!store.s.traffic || x.vehicle === 'foot') return '';
  const t = trafficSummary(x);
  const src = t.source === 'live' ? 'Trực tiếp (TomTom)' : 'Dự báo theo giờ cao điểm';
  if (!t.count) return `<div class="traffic-line">● Giao thông thông thoáng · <small>${src}</small></div>`;
  const cls = t.jamCount ? 'jam' : 'slow';
  return `<div class="traffic-line ${cls}">⚠ ${t.jamCount ? `Tắc đường: ${t.count} đoạn` : `Đông xe: ${t.count} đoạn`}${t.delay >= 60 ? `, chậm ~${fmtDur(t.delay)}` : ''} · <small>${src}</small></div>`;
}

function routeNote(r) {
  const eng = r.engine === 'vnav'
    ? `Tuyến do VNav tự tính trên máy (thuật toán A*, ${r.mode === 'shortest' ? 'ưu tiên quãng đường ngắn nhất' : 'ưu tiên thời gian nhanh nhất'}) từ dữ liệu đường OpenStreetMap: một chiều, cấm rẽ, cấm xe máy/ô tô, đèn tín hiệu${r.graphSize ? ` – ${r.graphSize.arcs.toLocaleString('vi-VN')} đoạn đường, ${r.computeMs} ms` : ''}.`
    : 'Tuyến từ máy chủ OSRM (dữ liệu OpenStreetMap).';
  const tr = !store.s.traffic || r.vehicle === 'foot' ? ''
    : r.trafficSource === 'live' ? ' Thời gian đã tính theo tốc độ xe thực tế (TomTom).'
    : ' Thời gian đã tính theo dự báo giờ cao điểm và báo cáo tắc đường gần đây; thêm API key TomTom trong Cài đặt để có dữ liệu trực tiếp.';
  return escapeHtml(eng + tr + (r.note ? ' ' + r.note + '.' : ''));
}

function openRouteOptions() {
  const s = store.s;
  openModal(`<div class="modal-head"><h3>Tuỳ chọn tuyến đường</h3><button class="ic" data-close>✕</button></div>
    <div class="section-title">Ưu tiên</div>
    <div class="seg" id="prefSeg">
      <button data-pref="fastest" class="${s.routePref !== 'shortest' ? 'on' : ''}">⏱ Nhanh nhất</button>
      <button data-pref="shortest" class="${s.routePref === 'shortest' ? 'on' : ''}">📏 Ngắn nhất</button>
    </div>
    <div class="toggles">
      ${toggleRow('traffic', '🚦', 'Tính tắc đường', 'Tránh đoạn đang tắc / giờ cao điểm', s.traffic)}
      ${toggleRow('avoidHighway', '🛣️', 'Tránh đường cao tốc', 'Xe máy luôn tự động tránh cao tốc', s.avoidHighway)}
      ${toggleRow('avoidToll', '💵', 'Tránh trạm thu phí', 'Đường BOT, cao tốc thu phí (xe máy không phải trả phí)', s.avoidToll)}
      ${toggleRow('avoidFerry', '⛴️', 'Tránh phà', 'Đi đường bộ / cầu dù xa hơn', s.avoidFerry)}
    </div>
    <div class="note">“Ngắn nhất” chọn tuyến có tổng quãng đường nhỏ nhất. “Nhanh nhất” tính theo tốc độ từng loại đường, đèn tín hiệu, rẽ trái/quay đầu và tình trạng tắc đường.</div>`, () => computeRoutes());
  $('#prefSeg').onclick = e => {
    const b = e.target.closest('[data-pref]');
    if (!b) return;
    store.set('routePref', b.dataset.pref);
    $$('#prefSeg button').forEach(x => x.classList.toggle('on', x === b));
  };
}

// Bấm vào tuyến thay thế trên bản đồ
map.on('click', 'route-alt', e => {
  if (app.mode !== 'dir') return;
  const idx = e.features[0]?.properties.idx;
  if (idx != null) { app.dir.sel = idx; drawRoutes(false); renderRoutesSheet(); }
});

// ====================================================================
//  Dẫn đường
// ====================================================================
let wasPitch = null;
const nav = new Navigator(core, {
  onPuck: (p, h) => updatePuck(p, h, true),
  onUpdate: renderNav,
  onInfo: msg => toast(msg),
  onFollowChange: f => $('#btnRecenter').classList.toggle('hidden', f),
  onArrive: () => {
    toast('Bạn đã đến nơi!', 4000);
    setTimeout(() => { if (app.mode === 'nav') stopNav(true); }, 4000);
  },
  onReroute: async (pos, heading) => {
    try {
      const routes = await findRoutes([pos, ...remainingStops(pos)], store.s.vehicle, routeOpts({ bearing: heading, reroute: true, reuse: true }));
      useNavRoute(routes[0], routes);
      toast('Đã cập nhật lộ trình mới');
    } catch { toast('Không tính lại được lộ trình'); }
  },
  onJamDetected: info => handleJam(info)
});

// Các điểm dừng còn lại (bỏ các điểm trung gian đã đi qua)
function remainingStops(pos) {
  const pts = app.dir.points.slice(1).filter(Boolean).map(p => p.lngLat);
  while (pts.length > 1 && haversine(pos, pts[0]) < 60) pts.shift();
  return pts;
}

function useNavRoute(r, all) {
  app.dir.routes = all || [r]; app.dir.sel = app.dir.routes.indexOf(r);
  drawRouteLine(r);
  nav.replaceRoute(r);
}

// Tắc đường khi đang dẫn đường: ghi nhận, tìm tuyến tránh và hỏi người dùng có muốn đổi không
let jamBusy = false, offerTimer = null;
async function handleJam({ point, heading, along, auto }) {
  if (jamBusy || !nav.active) return;
  jamBusy = true;
  const r = nav.route;
  // Đánh dấu ~400 m phía trước là đang tắc
  reportsAlong(r.coords, r.cum, Math.max(0, along - 50), Math.min(r.distance, along + 400), heading, { factor: 0.15, source: auto ? 'auto' : 'user' });
  if (auto) { speak('Có vẻ đường đang tắc. Đang tìm đường tránh'); toast('🚧 Phát hiện tắc đường – đang tìm đường tránh…', 3000); }
  else toast('Đã ghi nhận tắc đường. Đang tìm đường tránh…', 3000);
  try {
    const routes = await findRoutes([point, ...remainingStops(point)], store.s.vehicle, routeOpts({ bearing: heading, reuse: true }));
    if (!nav.active) return;
    // Đoạn tắc = ~400 m phía trước trên tuyến hiện tại. Tuyến nào còn đi qua đoạn này là "đi tiếp", không qua là "đường tránh".
    const samples = [];
    for (let a = along + 40; a <= Math.min(r.distance, along + 400); a += 60) samples.push(pointAlong(r.coords, r.cum, a).point);
    const passesJam = x => samples.filter(pt => projectOnLine(pt, x.coords, x.cum).dist < 25).length >= samples.length / 2;
    const stay = routes.find(passesJam);
    const detour = routes.filter(x => !passesJam(x)).sort((a, b) => a.duration - b.duration)[0];
    // Thời gian nếu đi tiếp: dùng tuyến tính được, hoặc ước lượng = thời gian còn lại + thời gian chậm trong đoạn tắc
    const v = Math.max(3, nav._expectedKmh() / 3.6);
    const stayTime = stay ? stay.duration : nav._remainTime() + (Math.min(400, r.distance - along) / v) * (1 / 0.15 - 1);
    const save = detour ? stayTime - detour.duration : 0;
    if (detour && save > 120) offerRoute(detour, routes, save);
    else {
      if (stay) useNavRoute(stay, routes);
      const msg = 'Không có đường tránh nhanh hơn, tiếp tục theo lộ trình hiện tại';
      toast(msg); if (!auto) speak(msg);
    }
  } catch (e) {
    console.warn(e);
    toast('Không tìm được đường tránh');
  } finally { jamBusy = false; }
}

function offerRoute(best, all, save) {
  const el = $('#navOffer');
  const via = best.via.length ? ' qua ' + best.via.join(', ') : '';
  el.innerHTML = `<b>Có đường tránh tắc nhanh hơn ${fmtDur(save)}</b><span>${escapeHtml(via.trim() ? 'Đi' + via : '')} · ${fmtDist(best.distance)}</span>
    <div class="row"><button class="pill primary" data-o="yes">Đổi tuyến</button><button class="pill" data-o="no">Giữ tuyến</button></div><div class="bar"></div>`;
  el.classList.remove('hidden');
  speak(`Có đường tránh tắc nhanh hơn khoảng ${Math.round(save / 60)} phút${via}. Bấm đổi tuyến để đi đường này`);
  core.setData('route-alt', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { idx: -1 }, geometry: { type: 'LineString', coordinates: best.coords } }] });
  const close = accept => {
    clearTimeout(offerTimer);
    el.classList.add('hidden'); el.onclick = null;
    core.setData('route-alt', null);
    if (accept) { useNavRoute(best, all); speak('Đã đổi sang tuyến tránh tắc'); }
  };
  el.onclick = e => { const b = e.target.closest('[data-o]'); if (b) close(b.dataset.o === 'yes'); };
  clearTimeout(offerTimer);
  offerTimer = setTimeout(() => close(true), 15000); // không trả lời → tự đổi (như các app dẫn đường)
}

$('#btnReportJam').addEventListener('click', () => {
  if (!nav.active || !nav.lastPos) return;
  handleJam({ point: nav.lastPos.point, heading: nav.lastPos.heading, along: nav.along, auto: false });
});

function startNav(simulate) {
  const r = app.dir.routes[app.dir.sel];
  if (!r) return;
  unlockAudio();
  sheet.close(true);
  setMode('nav');
  core.setData('route-alt', null);
  wasPitch = core.is3D;
  if (!core.is3D) { core.is3D = true; core.applyDetailSettings(); }
  update3DButton();
  $('#navSim').classList.toggle('hidden', !simulate);
  $('#simVal').textContent = store.s.simSpeed;
  $('#btnNavVoice').classList.toggle('off', !store.s.voice);
  $('#btnRecenter').classList.add('hidden');
  $('#navOffer').classList.add('hidden');
  $('#btnReportJam').classList.toggle('hidden', r.vehicle === 'foot');
  nav.start(r, app.dir.points.map(p => p.lngLat), { simulate });
}

function stopNav(arrived = false) {
  nav.stop();
  clearTimeout(offerTimer); $('#navOffer').classList.add('hidden');
  updatePuck(app.myPos || nav.lastPos?.point || map.getCenter().toArray(), app.myHeading, false);
  if (!app.myPos) puck.remove();
  core.is3D = !!wasPitch; core.applyDetailSettings(); update3DButton();
  if (arrived) {
    const dest = app.dir.points[app.dir.points.length - 1];
    closeDirections();
    map.easeTo({ pitch: core.is3D ? 60 : 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
    if (dest) selectPlace(dest);
  } else {
    setMode('dir');
    map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, duration: 0 });
    drawRoutes(true);
    renderRoutesSheet();
  }
}

let lastRenderedStep = -1;
function renderNav(s) {
  if (s.stepIndex !== lastRenderedStep) {
    $('#navIcon').innerHTML = maneuverSVG(s.step.type, s.step.modifier, 54);
    $('#navInstr').textContent = s.step.text;
    lastRenderedStep = s.stepIndex;
    // Làn đường
    const lanes = s.step.lanes;
    if (lanes && lanes.length > 1) {
      $('#navLanes').innerHTML = lanes.map(l => `<span class="lane ${l.valid ? 'ok' : ''}">${maneuverSVG('turn', laneMod(l.indications), 30)}</span>`).join('');
      $('#navLanes').classList.remove('hidden');
    } else $('#navLanes').classList.add('hidden');
  }
  $('#navDist').textContent = s.step.type === 'arrive' && s.toStep < 30 ? 'Đã đến' : fmtDist(s.toStep);
  if (s.next && s.toStep < 400 && s.step.type !== 'arrive') {
    $('#navThen').innerHTML = `Sau đó ${maneuverSVG(s.next.type, s.next.modifier, 20)} <span>${escapeHtml(s.next.text)}</span>`;
    $('#navThen').classList.remove('hidden');
  } else $('#navThen').classList.add('hidden');
  $('#navTime').textContent = fmtClock(s.eta);
  $('#navMeta').textContent = `${fmtDur(s.remainTime)} · ${fmtDist(s.remaining)}`;
  speedBox('#spNow', '#spLimit', s.speedKmh, s.limit, s.overspeed);
  hazardBox('#navHazard', s.hazard);
  jamBox(s.jam);
}

function jamBox(j) {
  const el = $('#navJam');
  if (!j) { el.classList.add('hidden'); return; }
  el.className = 'nav-jam ' + j.level;
  const what = j.level === 'jam' ? 'Tắc đường' : 'Đông xe, đi chậm';
  el.innerHTML = `<span class="jdot"></span><div>${what}${j.name ? ' – ' + escapeHtml(j.name) : ''}<small>${j.inside ? 'Đang trong đoạn' : 'Phía trước ' + fmtDist(j.dist)} · dài ${fmtDist(j.length)}${j.delay >= 30 ? ` · chậm ~${fmtDur(j.delay)}` : ''}</small></div>`;
}

function laneMod(ind) {
  const i = (ind || [])[0] || 'straight';
  return i === 'none' ? 'straight' : i;
}

function speedBox(nowSel, limSel, v, limit, over) {
  const n = $(nowSel);
  n.querySelector('b').textContent = Math.max(0, v | 0);
  n.classList.toggle('over', !!over);
  const l = $(limSel);
  if (limit) { l.textContent = limit; l.classList.remove('hidden'); } else l.classList.add('hidden');
}

function hazardBox(sel, h) {
  const el = $(sel);
  if (!h) { el.classList.add('hidden'); return; }
  el.innerHTML = `<img src="${signDataURL(h.icon)}" alt=""><div>${escapeHtml(h.label)}<small>Phía trước ${fmtDist(h.dist)}</small></div>`;
  el.classList.remove('hidden');
}

$('#btnNavExit').addEventListener('click', () => stopNav(false));
$('#btnRecenter').addEventListener('click', () => nav.recenter());
$('#btnNavVoice').addEventListener('click', () => {
  store.set('voice', !store.s.voice);
  $('#btnNavVoice').classList.toggle('off', !store.s.voice);
  toast(store.s.voice ? 'Đã bật giọng nói' : 'Đã tắt giọng nói');
  if (!store.s.voice) speechSynthesis?.cancel();
});
$('#btnNavOverview').addEventListener('click', () => {
  nav.follow = false;
  $('#btnRecenter').classList.remove('hidden');
  const rest = nav.route.coords.slice(nav.lastIdx);
  const b = bboxOf(rest.length > 1 ? rest : nav.route.coords);
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 200, bottom: 140, left: 50, right: 50 }, pitch: 0, bearing: 0 });
});
$('#simSlower').addEventListener('click', () => { nav.setSimSpeed(nav.simSpeed - 10); $('#simVal').textContent = nav.simSpeed; });
$('#simFaster').addEventListener('click', () => { nav.setSimSpeed(nav.simSpeed + 10); $('#simVal').textContent = nav.simSpeed; });

// ====================================================================
//  Chế độ lái xe tự do
// ====================================================================
const drive = new FreeDrive({
  onPuck: (p, h) => {
    updatePuck(p, h, true);
    const hgt = map.getContainer().clientHeight;
    map.easeTo({ center: p, bearing: h, zoom: 16.5, pitch: core.is3D ? 60 : 0, padding: { top: hgt * 0.4, bottom: 0, left: 0, right: 0 }, duration: 900, easing: t => t });
  },
  onUpdate: s => {
    speedBox('#dNow', '#dLimit', s.speedKmh, s.limit, s.overspeed);
    $('#driveRoad').textContent = s.road || '';
    hazardBox('#driveHazard', s.hazard);
  },
  onInfo: msg => toast(msg)
});
function startDrive() {
  closeDrawer(); sheet.close(true);
  setMode('drive');
  drive.start();
}
$('#btnDriveExit').addEventListener('click', () => {
  drive.stop();
  setMode('browse');
  map.easeTo({ padding: { top: 0, bottom: 0, left: 0, right: 0 }, pitch: core.is3D ? 60 : 0 });
  if (app.myPos) updatePuck(app.myPos, app.myHeading, false);
});

// ====================================================================
//  Đo khoảng cách
// ====================================================================
function startMeasure() {
  closeDrawer(); sheet.close(true);
  app.measure = [];
  updateMeasure();
  setMode('measure');
}
function updateMeasure() {
  const pts = app.measure;
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += haversine(pts[i - 1], pts[i]);
  $('#measureVal').textContent = fmtDist(d) || '0 m';
  const feats = pts.map(p => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } }));
  if (pts.length > 1) feats.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts } });
  core.setData('measure', { type: 'FeatureCollection', features: feats });
}
$('#btnMeasureUndo').addEventListener('click', () => { app.measure.pop(); updateMeasure(); });
$('#btnMeasureClose').addEventListener('click', () => { app.measure = []; updateMeasure(); setMode('browse'); });

// ====================================================================
//  Tương tác bản đồ: chạm, chạm giữ
// ====================================================================
const POI_SOURCE_LAYERS = new Set(['poi', 'aerodrome_label', 'place', 'mountain_peak', 'water_name', 'park']);

map.on('click', e => {
  const ll = [e.lngLat.lng, e.lngLat.lat];
  if (app.mode === 'measure') { app.measure.push(ll); updateMeasure(); return; }
  if (app.pickOnMap) {
    const idx = app.pickOnMap.index; app.pickOnMap = null;
    reverseGeocode(ll).then(p => setDirPoint(idx, p));
    return;
  }
  if (app.mode === 'nav' || app.mode === 'drive') return;

  const bbox = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
  const feats = map.queryRenderedFeatures(bbox);
  if (app.mode === 'dir' && feats.some(f => f.layer.id === 'route-alt')) return;

  const sign = feats.find(f => f.layer.id === 'signs' || f.layer.id === 'signs-cam' || f.layer.id === 'route-signs');
  if (sign) { showSign(sign); return; }
  const poi = feats.find(f => f.layer.id === 'pois');
  if (poi && app.list) { selectPlace(app.list[poi.properties.i], { keepList: true }); return; }
  if (app.mode === 'dir') return;

  const base = feats.find(f => f.layer.type === 'symbol' && POI_SOURCE_LAYERS.has(f.sourceLayer) && (f.properties['name:vi'] || f.properties.name));
  if (base) {
    const pr = base.properties;
    const g = base.geometry.type === 'Point' ? base.geometry.coordinates : ll;
    const p = { name: pr['name:vi'] || pr.name, category: poiClassVi(pr.class, pr.subclass), lngLat: g, address: '' };
    selectPlace(p, { fly: false });
    return;
  }
  if (sheet.isOpen && (app.mode === 'place' || app.mode === 'list')) { sheet.close(); return; }
});

function poiClassVi(cls, sub) {
  const m = { restaurant: 'Nhà hàng', cafe: 'Cà phê', fuel: 'Cây xăng', hospital: 'Bệnh viện', school: 'Trường học', college: 'Trường học', bank: 'Ngân hàng', lodging: 'Lưu trú', shop: 'Cửa hàng', grocery: 'Tạp hoá', place_of_worship: 'Nơi thờ tự', park: 'Công viên', bus: 'Điểm xe buýt', railway: 'Ga tàu', attraction: 'Điểm tham quan', museum: 'Bảo tàng', fast_food: 'Đồ ăn nhanh', pharmacy: 'Nhà thuốc', parking: 'Bãi đỗ xe', town_hall: 'Cơ quan hành chính', police: 'Công an', city: 'Thành phố', town: 'Thị xã', village: 'Làng/Xã', suburb: 'Khu vực' };
  return m[sub] || m[cls] || '';
}

function showSign(f) {
  const pr = f.properties;
  let tags = {};
  try { tags = JSON.parse(pr.tags || '{}'); } catch {}
  const extra = Object.entries(tags).filter(([k]) => /maxspeed|direction|name|ref|traffic_sign|surveillance|operator/.test(k)).map(([k, v]) => `<div class="info-row"><div class="k">·</div><div><b>${escapeHtml(k)}</b>: ${escapeHtml(v)}</div></div>`).join('');
  sheet.open(`<div class="place-head" style="display:flex;gap:14px;align-items:center"><img src="${signDataURL(pr.icon)}" width="48" height="48" alt=""><div><h2>${escapeHtml(pr.label || SIGN_LABELS[pr.icon] || 'Biển báo')}</h2><div class="cat">Dữ liệu OpenStreetMap</div></div></div>
    <div class="info-list">${extra}</div>`, { peek: 170 });
}

// Chạm giữ để ghim (iPhone)
(function longPress() {
  let t = null, p0 = null;
  const clear = () => { clearTimeout(t); t = null; };
  map.on('touchstart', e => {
    if (e.originalEvent.touches.length !== 1) { clear(); return; }
    p0 = e.point;
    const ll = [e.lngLat.lng, e.lngLat.lat];
    clear();
    t = setTimeout(() => { t = null; onLongPress(ll); }, 550);
  });
  map.on('touchmove', e => { if (t && p0 && (Math.abs(e.point.x - p0.x) > 8 || Math.abs(e.point.y - p0.y) > 8)) clear(); });
  map.on('touchend', clear);
  map.on('touchcancel', clear);
  map.on('movestart', e => { if (e.originalEvent) clear(); });
  map.on('contextmenu', e => onLongPress([e.lngLat.lng, e.lngLat.lat]));
})();

async function onLongPress(ll) {
  if (app.mode === 'nav' || app.mode === 'drive' || app.mode === 'measure') return;
  navigator.vibrate?.(20);
  if (app.mode === 'dir') {
    const p = await reverseGeocode(ll);
    setDirPoint(app.dir.points.length - 1, p);
    return;
  }
  selectPlace({ name: 'Vị trí đã ghim', address: '', lngLat: ll, type: 'coord' }, { fly: false });
}

// ====================================================================
//  La bàn, 2D/3D
// ====================================================================
map.on('rotate', () => { $('#compassNeedle').style.transform = `rotate(${-map.getBearing()}deg)`; });
$('#btnCompass').addEventListener('click', () => {
  if (Math.abs(map.getBearing()) > 1) map.easeTo({ bearing: 0, duration: 500 });
  else if (map.getPitch() > 1) { core.set3D(false); update3DButton(); }
});
$('#btn3d').addEventListener('click', () => { core.set3D(!core.is3D); update3DButton(); });
function update3DButton() {
  const b = $('#btn3d');
  b.classList.toggle('on', core.is3D);
  b.textContent = core.is3D ? '3D' : '2D';
}
map.on('pitchend', () => {
  if (app.mode === 'nav') return;
  const p = map.getPitch();
  if (p > 15 && !core.is3D) { core.is3D = true; core.applyDetailSettings(); update3DButton(); }
  else if (p < 3 && core.is3D) { core.is3D = false; core.applyDetailSettings(); update3DButton(); }
});
core.onStyleReady = () => {
  if (core.is3D !== map.getPitch() > 15) core.is3D = map.getPitch() > 15;
  core.applyDetailSettings();
  update3DButton();
  document.body.classList.toggle('dark', core.mapType === 'night' || core.mapType === 'satellite');
  applyTrafficLayer();
  loadViewData();
};

// Lớp giao thông trực tiếp (ảnh raster của TomTom, nằm dưới tuyến đường)
function applyTrafficLayer() {
  if (!map.isStyleLoaded()) return;
  const on = store.s.trafficLayer && store.s.tomtomKey;
  const has = !!map.getSource('traffic-flow');
  if (has) { map.removeLayer('traffic-flow'); map.removeSource('traffic-flow'); }
  if (!on) return;
  map.addSource('traffic-flow', { type: 'raster', tiles: [flowTileUrl(store.s.tomtomKey)], tileSize: 256, attribution: '© TomTom' });
  const before = ['route-alt-casing', 'route-casing', 'route-line'].find(id => map.getLayer(id));
  map.addLayer({ id: 'traffic-flow', type: 'raster', source: 'traffic-flow', paint: { 'raster-opacity': 0.85 } }, before);
}

// ====================================================================
//  Lớp dữ liệu theo khung nhìn: biển báo, giới hạn tốc độ
// ====================================================================
const loadViewData = debounce(async () => {
  if (app.mode === 'nav' || app.mode === 'drive') return;
  const z = map.getZoom();
  const b = map.getBounds();
  const bounds = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  if (store.s.signs && z >= 13) {
    try { core.setData('signs', await fetchSignsInView(bounds, z)); } catch (e) { if (e.name !== 'AbortError') console.warn('signs', e); }
  }
  if (store.s.speedLimits && z >= 14.5 && app.mode !== 'dir') {
    try { core.setData('speedlimits', await fetchSpeedLimitsInView(bounds)); } catch (e) { if (e.name !== 'AbortError') console.warn('limits', e); }
  }
}, 900);
map.on('moveend', loadViewData);

// ====================================================================
//  Thời tiết
// ====================================================================
const WX = { 0: ['☀️', 'Trời quang'], 1: ['🌤️', 'Ít mây'], 2: ['⛅', 'Có mây'], 3: ['☁️', 'Nhiều mây'], 45: ['🌫️', 'Sương mù'], 48: ['🌫️', 'Sương mù'],
  51: ['🌦️', 'Mưa phùn'], 53: ['🌦️', 'Mưa phùn'], 55: ['🌧️', 'Mưa phùn'], 61: ['🌧️', 'Mưa nhỏ'], 63: ['🌧️', 'Mưa vừa'], 65: ['🌧️', 'Mưa to'],
  80: ['🌦️', 'Mưa rào'], 81: ['🌧️', 'Mưa rào'], 82: ['⛈️', 'Mưa rất to'], 95: ['⛈️', 'Dông'], 96: ['⛈️', 'Dông, mưa đá'], 99: ['⛈️', 'Dông, mưa đá'] };
let wxAt = null, wxT = 0;
const loadWeather = debounce(async () => {
  const c = [map.getCenter().lng, map.getCenter().lat];
  if (map.getZoom() < 7) { $('#weather').classList.add('hidden'); return; }
  if (wxAt && haversine(wxAt, c) < 8000 && Date.now() - wxT < 30 * 60000) return;
  try {
    const j = await fetchJSON(`${SOURCES.weather}?latitude=${c[1].toFixed(3)}&longitude=${c[0].toFixed(3)}&current=temperature_2m,weather_code,is_day&timezone=auto`, { timeout: 8000 });
    wxAt = c; wxT = Date.now();
    const code = j.current.weather_code, t = Math.round(j.current.temperature_2m);
    let [ico, txt] = WX[code] || ['🌡️', ''];
    if (!j.current.is_day && code <= 1) ico = '🌙';
    const el = $('#weather');
    el.innerHTML = `<span>${ico}</span><b>${t}°</b>`;
    el.title = txt;
    el.classList.remove('hidden');
  } catch { /* bỏ qua */ }
}, 1500);
map.on('moveend', loadWeather);
$('#weather').addEventListener('click', e => toast(e.currentTarget.title || 'Thời tiết hiện tại (Open-Meteo)'));

// ====================================================================
//  Modal, công tắc
// ====================================================================
let modalOnClose = null;
function openModal(html, onClose) {
  $('#modalCard').innerHTML = html;
  $('#modal').classList.remove('hidden');
  modalOnClose = onClose || null;
}
function closeModal() {
  $('#modal').classList.add('hidden');
  const f = modalOnClose; modalOnClose = null; f?.();
}
$('#modal').addEventListener('click', e => {
  if (e.target.id === 'modal' || e.target.closest('[data-close]')) closeModal();
});
$('#modal').addEventListener('change', e => {
  const t = e.target;
  const key = t.dataset.key;
  if (!key) return;
  const v = t.type === 'checkbox' ? t.checked : t.type === 'range' || t.type === 'number' ? +t.value : t.value;
  store.set(key, v);
  const out = t.closest('.trow')?.querySelector('output');
  if (out) out.textContent = t.value;
  if (key === 'trafficLayer' || key === 'tomtomKey') {
    applyTrafficLayer();
    if (key === 'trafficLayer' && v && !store.s.tomtomKey) toast('Nhập API key TomTom trong Cài đặt để xem giao thông trực tiếp');
  }
  if (['terrain3d', 'hillshade', 'buildings3d', 'signs', 'speedLimits'].includes(key)) {
    core.applyDetailSettings();
    if (key === 'terrain3d' && v && map.getPitch() < 30) { core.set3D(true); update3DButton(); }
    if ((key === 'signs' || key === 'speedLimits') && v) { loadViewData(); if (map.getZoom() < 13) toast('Phóng to bản đồ để xem biển báo'); }
  }
});
$('#modal').addEventListener('input', e => {
  const out = e.target.closest('.trow')?.querySelector('output');
  if (out && e.target.type === 'range') out.textContent = e.target.value;
});

function toggleRow(key, ico, label, sub, on) {
  return `<label class="trow"><span class="tico">${ico}</span><span class="tl">${label}${sub ? `<small>${sub}</small>` : ''}</span><span class="sw"><input type="checkbox" data-key="${key}" ${on ? 'checked' : ''}><span></span></span></label>`;
}

// ---- Lớp bản đồ ----
function openLayers() {
  const s = store.s;
  const types = [['standard', 'Mặc định'], ['satellite', 'Vệ tinh'], ['terrain', 'Địa hình'], ['night', 'Ban đêm']];
  openModal(`<div class="modal-head"><h3>Loại bản đồ</h3><button class="ic" data-close>✕</button></div>
    <div class="maptypes">${types.map(([k, l]) => `<button class="mt ${core.mapType === k ? 'on' : ''}" data-mt="${k}"><span class="th ${k}"></span>${l}</button>`).join('')}</div>
    <div class="section-title">Chi tiết bản đồ</div>
    <div class="toggles">
      ${toggleRow('buildings3d', '🏙️', 'Toà nhà 3D', 'Hiển thị khi xem 3D (nghiêng bản đồ)', s.buildings3d)}
      ${toggleRow('terrain3d', '🏔️', 'Địa hình 3D', 'Núi, đồi nổi khối theo độ cao thực', s.terrain3d)}
      ${toggleRow('hillshade', '⛰️', 'Đổ bóng địa hình', '', s.hillshade)}
      ${toggleRow('signs', '🚸', 'Biển báo & camera', 'Camera tốc độ, đèn, STOP, đường sắt, gờ giảm tốc…', s.signs)}
      ${toggleRow('speedLimits', '🔴', 'Giới hạn tốc độ', 'Biển tốc độ tối đa trên từng đoạn đường', s.speedLimits)}
      ${toggleRow('trafficLayer', '🚦', 'Giao thông trực tiếp', s.tomtomKey ? 'Màu tốc độ xe thực tế (TomTom)' : 'Cần nhập API key TomTom trong Cài đặt', s.trafficLayer)}
    </div>
    <div class="note">Nghiêng bản đồ bằng hai ngón tay vuốt lên/xuống, xoay bằng hai ngón tay để xem 3D.</div>`);
  $('#modalCard').onclick = e => {
    const b = e.target.closest('[data-mt]');
    if (!b) return;
    $$('.mt').forEach(x => x.classList.toggle('on', x === b));
    core.setMapType(b.dataset.mt);
  };
}
$('#btnLayers').addEventListener('click', openLayers);

// ---- Chú giải biển báo ----
function openLegend() {
  closeDrawer();
  openModal(`<div class="modal-head"><h3>Chú giải biển báo</h3><button class="ic" data-close>✕</button></div>
    <div class="legend">${Object.entries(SIGN_LABELS).map(([k, v]) => `<div><img src="${signDataURL(k)}" alt="">${v}</div>`).join('')}
    <div><img src="${signDataURL('limit-50')}" alt="">Tốc độ tối đa</div></div>
    <div class="note">Dữ liệu biển báo, camera và giới hạn tốc độ lấy từ OpenStreetMap do cộng đồng đóng góp, có thể chưa đầy đủ. Bạn có thể bổ sung tại openstreetmap.org để mọi người cùng dùng.</div>`);
}

// ---- Cài đặt ----
function openSettings() {
  closeDrawer();
  const s = store.s, prevStyle = s.customStyle;
  openModal(`<div class="modal-head"><h3>Cài đặt</h3><button class="ic" data-close>✕</button></div>
    <div class="section-title">Dẫn đường</div>
    <div class="toggles">
      ${toggleRow('voice', '🔊', 'Hướng dẫn bằng giọng nói', 'Tiếng Việt', s.voice)}
      <div class="trow"><span class="tico">⏩</span><span class="tl">Tốc độ đọc</span><input type="range" min="0.7" max="1.4" step="0.1" value="${s.voiceRate}" data-key="voiceRate"><output>${s.voiceRate}</output></div>
      <div class="trow"><span class="tico">🗣️</span><span class="tl">Thử giọng nói</span><button class="pill" id="btnTestVoice">Nghe thử</button></div>
      ${toggleRow('cameraWarn', '📷', 'Cảnh báo camera & nguy hiểm', 'Đọc cảnh báo khi đến gần', s.cameraWarn)}
      <div class="trow"><span class="tico">⚠️</span><span class="tl">Cảnh báo khi vượt quá<small>km/h so với giới hạn</small></span><input type="range" min="0" max="15" step="1" value="${s.overspeedTolerance}" data-key="overspeedTolerance"><output>${s.overspeedTolerance}</output></div>
      <div class="trow"><span class="tico">🎮</span><span class="tl">Tốc độ mô phỏng (km/h)</span><input type="range" min="10" max="120" step="5" value="${s.simSpeed}" data-key="simSpeed"><output>${s.simSpeed}</output></div>
    </div>
    <div class="section-title">Tìm đường & giao thông</div>
    <div class="toggles">
      <div class="trow col"><span class="tl">Bộ tìm đường<small>VNav tự tính tuyến ngay trên điện thoại bằng thuật toán A* (tối đa ~60 km cho ô tô/xe máy, 15 km đi bộ); xa hơn tự chuyển sang máy chủ OSRM.</small></span>
        <select data-key="routeEngine">
          <option value="vnav" ${s.routeEngine !== 'osrm' ? 'selected' : ''}>VNav – tự tính trên máy (A*)</option>
          <option value="osrm" ${s.routeEngine === 'osrm' ? 'selected' : ''}>Máy chủ OSRM</option>
        </select></div>
      <div class="trow col"><span class="tl">Ưu tiên tuyến</span>
        <select data-key="routePref">
          <option value="fastest" ${s.routePref !== 'shortest' ? 'selected' : ''}>Nhanh nhất (thời gian)</option>
          <option value="shortest" ${s.routePref === 'shortest' ? 'selected' : ''}>Ngắn nhất (quãng đường)</option>
        </select></div>
      ${toggleRow('traffic', '🚦', 'Tính tắc đường khi tìm đường', 'Giờ cao điểm, báo cáo tắc, dữ liệu trực tiếp', s.traffic)}
      ${toggleRow('trafficVoice', '📢', 'Thông báo tắc đường', 'Đọc cảnh báo khi sắp tới đoạn tắc', s.trafficVoice)}
      <div class="trow col"><span class="tl">API key TomTom Traffic (tuỳ chọn)<small>Để có tốc độ xe thực tế theo thời gian thực và lớp màu giao thông trên bản đồ. Đăng ký miễn phí tại developer.tomtom.com. Không có key, VNav dùng dự báo theo giờ cao điểm + báo cáo tắc đường.</small></span>
        <input type="text" data-key="tomtomKey" value="${escapeHtml(s.tomtomKey)}" placeholder="TomTom API key" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      <div class="trow"><span class="tico">🧹</span><span class="tl">Xoá các báo cáo tắc đường</span><button class="pill" id="btnClearJams">Xoá</button></div>
    </div>
    <div class="section-title">Nguồn địa chỉ & tìm kiếm</div>
    <div class="toggles">
      <div class="trow col"><span class="tl">Nguồn dữ liệu địa chỉ<small>Mặc định dùng OpenStreetMap (miễn phí). Vietmap hoặc Goong có số nhà, ngõ/hẻm, phường/xã chi tiết hơn – cần API key của bạn (đăng ký tại trang nhà phát triển của họ).</small></span>
        <select data-key="geocoder">
          <option value="osm" ${s.geocoder === 'osm' ? 'selected' : ''}>OpenStreetMap (miễn phí)</option>
          <option value="vietmap" ${s.geocoder === 'vietmap' ? 'selected' : ''}>Vietmap (cần API key)</option>
          <option value="goong" ${s.geocoder === 'goong' ? 'selected' : ''}>Goong (cần API key)</option>
        </select>
        <input type="text" data-key="geoKey" value="${escapeHtml(s.geoKey)}" placeholder="API key" autocapitalize="off" autocorrect="off" spellcheck="false">
      </div>
    </div>
    <div class="section-title">Nguồn bản đồ nâng cao</div>
    <div class="toggles"><div class="trow col"><span class="tl">Style URL tùy chỉnh (MapLibre/Mapbox GL)<small>Ví dụ style của Vietmap, Goong, MapTiler… kèm API key của bạn. Để trống để dùng bản đồ mở mặc định.</small></span>
      <input type="text" data-key="customStyle" value="${escapeHtml(s.customStyle)}" placeholder="https://…/style.json?apikey=…" autocapitalize="off" autocorrect="off"></div></div>
    <div class="section-title">Dữ liệu</div>
    <div class="toggles">
      <div class="trow"><span class="tico">🗑️</span><span class="tl">Xoá lịch sử tìm kiếm</span><button class="pill" id="btnClearH">Xoá</button></div>
      <div class="trow"><span class="tico">♻️</span><span class="tl">Khôi phục mặc định<small>Xoá toàn bộ dữ liệu trên máy</small></span><button class="pill danger" id="btnReset">Đặt lại</button></div>
    </div>`, () => { if (store.s.customStyle !== prevStyle) core.setMapType(core.mapType); });
  $('#btnTestVoice').onclick = () => speak('Sau 300 mét, rẽ phải vào phố Tràng Tiền. Phía trước có camera giám sát tốc độ.', { force: true, interrupt: true });
  $('#btnClearH').onclick = () => { store.clearHistory(); toast('Đã xoá lịch sử'); };
  $('#btnClearJams').onclick = () => { localStorage.removeItem('vnav.jams'); toast('Đã xoá báo cáo tắc đường'); };
  $('#btnReset').onclick = () => { if (confirm('Xoá toàn bộ dữ liệu và cài đặt?')) store.reset(); };
}

function openSaved() {
  closeDrawer();
  const sv = store.places.saved;
  if (!sv.length) { toast('Chưa có địa điểm đã lưu'); return; }
  showList('⭐ Địa điểm đã lưu', sv.map(p => ({ ...p, distance: app.myPos ? haversine(app.myPos, p.lngLat) : undefined })), '⭐');
}
function openHistory() {
  closeDrawer();
  if (!store.history.length) { toast('Chưa có lịch sử'); return; }
  showList('🕘 Gần đây', store.history, '🕘');
}
function goPlace(k) {
  closeDrawer();
  const p = store.places[k];
  if (!p) { toast(`Tìm một địa điểm rồi chọn “Đặt làm ${k === 'home' ? 'Nhà' : 'Công ty'}”`); enterSearch(); return; }
  openDirections(p);
}
function shareMyLocation() {
  closeDrawer();
  if (!app.myPos) { toast('Chưa xác định được vị trí'); return; }
  sharePlace({ name: 'Vị trí của tôi', lngLat: app.myPos });
}
function openInstall() {
  closeDrawer();
  openModal(`<div class="modal-head"><h3>Cài VNav lên iPhone</h3><button class="ic" data-close>✕</button></div>
    <div class="note" style="font-size:15px;color:var(--fg)">
      1. Mở trang này bằng <b>Safari</b>.<br>
      2. Bấm nút <b>Chia sẻ</b> <span style="font-size:18px">⬆︎</span> ở thanh dưới.<br>
      3. Chọn <b>“Thêm vào MH chính”</b> (Add to Home Screen).<br>
      4. Mở VNav từ biểu tượng trên màn hình chính – ứng dụng chạy toàn màn hình như app thật.<br><br>
      Khi được hỏi, hãy cho phép <b>Vị trí</b> (Cài đặt › Quyền riêng tư › Dịch vụ định vị › Safari › “Khi dùng app” và bật “Vị trí chính xác”).
    </div>`);
}
function openAbout() {
  closeDrawer();
  openModal(`<div class="modal-head"><h3>Giới thiệu</h3><button class="ic" data-close>✕</button></div>
    <div class="note" style="color:var(--fg)"><b>VNav</b> – bản đồ & dẫn đường cho Việt Nam, chạy trên trình duyệt và cài được lên iPhone.</div>
    <div class="note"><b>Nguồn dữ liệu (mở, miễn phí):</b><br>
      • Bản đồ: © OpenStreetMap contributors, OpenFreeMap (OpenMapTiles)<br>
      • Vệ tinh: Esri World Imagery<br>
      • Địa hình: OpenTopoMap, AWS Terrain Tiles (Mapzen)<br>
      • Chỉ đường: OSRM (routing.openstreetmap.de – FOSSGIS)<br>
      • Tìm kiếm: Photon (Komoot), Nominatim<br>
      • Biển báo, camera, giới hạn tốc độ: OpenStreetMap qua Overpass API<br>
      • Thời tiết, độ cao: Open-Meteo<br><br>
      Bản đồ luôn thể hiện <b>quần đảo Hoàng Sa và Trường Sa thuộc chủ quyền Việt Nam</b>.<br><br>
      Lưu ý: dữ liệu cộng đồng có thể chưa đầy đủ; không có dữ liệu tắc đường thời gian thực. Luôn quan sát và tuân thủ biển báo thực tế.</div>`);
}

// ---- Drawer ----
const MENU = [
  ['🏠', 'Nhà', () => goPlace('home')],
  ['💼', 'Công ty', () => goPlace('work')],
  ['⭐', 'Địa điểm đã lưu', openSaved],
  ['🕘', 'Lịch sử', openHistory],
  null,
  ['🚗', 'Chế độ lái xe – cảnh báo camera', startDrive],
  ['🧭', 'Chỉ đường', () => { closeDrawer(); openDirections(null); }],
  ['📏', 'Đo khoảng cách', startMeasure],
  ['📤', 'Chia sẻ vị trí của tôi', shareMyLocation],
  null,
  ['🗺️', 'Lớp bản đồ', () => { closeDrawer(); openLayers(); }],
  ['🚸', 'Chú giải biển báo', openLegend],
  ['⚙️', 'Cài đặt', openSettings],
  ['📲', 'Cài lên iPhone', openInstall],
  ['ℹ️', 'Giới thiệu & nguồn dữ liệu', openAbout]
];
$('#drawerNav').innerHTML = MENU.map((m, i) => m ? `<button class="item" data-mi="${i}"><div class="ico">${m[0]}</div><div class="txt"><div class="t1">${m[1]}</div></div></button>` : '<hr>').join('');
$('#drawerNav').addEventListener('click', e => { const b = e.target.closest('[data-mi]'); if (b) MENU[+b.dataset.mi][2](); });
function openDrawer() { $('#drawer').classList.add('open'); $('#scrim').classList.add('show'); }
function closeDrawer() { $('#drawer').classList.remove('open'); $('#scrim').classList.remove('show'); }
$('#btnMenu').addEventListener('click', openDrawer);
$('#scrim').addEventListener('click', closeDrawer);
$('#btnDirections').addEventListener('click', () => openDirections(app.selected));

// ====================================================================
//  Khởi động
// ====================================================================
function openFromHash() {
  const m = /#p=(-?[\d.]+),(-?[\d.]+)(?:,(.*))?/.exec(location.hash);
  if (!m) return;
  const p = { name: decodeURIComponent(m[3] || '') || 'Địa điểm được chia sẻ', lngLat: [+m[2], +m[1]], address: '' };
  core.ready.then(() => { map.jumpTo({ center: p.lngLat, zoom: 16 }); selectPlace(p, { fly: false }); });
}

update3DButton();
startLocation();
openFromHash();
core.ready.then(() => { loadWeather(); });

// Gợi ý cài đặt trên iPhone (chỉ hiện một lần)
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
if (isIOS && !standalone && !localStorage.getItem('vnav.installHint')) {
  localStorage.setItem('vnav.installHint', '1');
  setTimeout(openInstall, 2500);
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

document.addEventListener('touchstart', unlockAudio, { once: true, passive: true });
