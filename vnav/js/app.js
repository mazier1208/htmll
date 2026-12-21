// VNav – ứng dụng bản đồ & dẫn đường Việt Nam (PWA cho iPhone)

import { CATEGORIES, SOURCES, APP_VERSION } from './config.js';
import { svgIcon, catIcon, tint } from './uiicons.js';
const PIN_ICO = tint('pin', '#5f6368'), STAR_ICO = tint('star', '#f29900'), CLOCK_ICO = tint('clock', '#5f6368');
import { $, $$, toast, debounce, fmtDist, fmtDur, fmtClock, fmtCoord, escapeHtml, haversine, bboxOf, fetchJSON, unlockAudio, projectOnLine, pointAlong } from './util.js';
import { store, placeId } from './store.js';
import { MapCore } from './mapcore.js';
import { searchPlaces, reverseGeocode, resolvePlace, enrichPlace, nearbyOverpass, nearbyNominatim, mergeNearby, catTags } from './search.js';
import { rankResults, matchHistory, TIERS } from './rank.js';
import { parseOpeningHours, openingStatus, weekTable, plusCode, shortPlusCode } from './address.js';
import { VEHICLES, routeSpeedFeatures } from './routing.js';
import { fetchSignsInView, fetchSpeedLimitsInView, overpass } from './overpass.js';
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
window.vnav.app = app;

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
let geoWatch = null;
app.userMovedMap = false;
function onPosition(p) {
  app.geoDenied = false;
  app.geoError = null;
  const first = !app.myPos;
  if (first || app.geoState !== 'ok') geoLog(`có vị trí, sai số ${Math.round(p.coords.accuracy)} m`);
  app.lastFixAt = Date.now();
  app.myPos = [p.coords.longitude, p.coords.latitude];
  app.myAccuracy = p.coords.accuracy;
  if (p.coords.heading != null && !isNaN(p.coords.heading) && p.coords.speed > 1) app.myHeading = p.coords.heading;
  if (app.mode !== 'nav' && app.mode !== 'drive') updatePuck(app.myPos, app.myHeading);
  setGeoState('ok');
  if (first) document.dispatchEvent(new CustomEvent('vnav:firstfix'));
  if (firstFix) {
    firstFix = false;
    // Lần đầu có vị trí: đưa bản đồ về chỗ người dùng, trừ khi họ đang xem chỗ khác
    const busy = app.userMovedMap || location.hash || new URLSearchParams(location.search).has('go') || app.mode !== 'browse';
    if (!busy) map.flyTo({ center: app.myPos, zoom: Math.max(map.getZoom(), 16), duration: 1200 });
  }
  const me = app.dir.points.find(q => q?.me);
  if (me) me.lngLat = app.myPos;
}
const STANDALONE = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
app.geoLog = [];
function geoLog(ev) {
  const t = new Date().toLocaleTimeString('vi-VN', { hour12: false });
  const last = app.geoLog.length - 1, m = last >= 0 && /^(\S+) (.*?)(?: ×(\d+))?$/.exec(app.geoLog[last]);
  if (m && m[2] === ev) { app.geoLog[last] = `${t} ${ev} ×${(+m[3] || 1) + 1}`; return; }
  app.geoLog.push(`${t} ${ev}`);
  if (app.geoLog.length > 12) app.geoLog.shift();
}
let geoAskedAt = 0, geoGesture = false;
function onGeoError(err) {
  app.geoError = err.code;
  const ms = Date.now() - geoAskedAt;
  geoLog(`lỗi ${err.code} (${['', 'bị từ chối', 'không xác định được', 'quá thời gian'][err.code] || '?'}) sau ${ms} ms${geoGesture ? ', có chạm' : ', tự động'}${err.message ? ': ' + err.message : ''}`);
  if (err.code === 1) {
    // Bị từ chối ngay lập tức khi app chưa được chạm vào: iOS (nhất là app ở MH chính) có thể chặn
    // yêu cầu không do người dùng bấm. Chờ lần chạm đầu tiên rồi hỏi lại một lần.
    if (!geoGesture && ms < 1500 && !app.geoRetryArmed) {
      app.geoRetryArmed = true;
      document.addEventListener('pointerup', () => { geoLog('thử lại sau lần chạm đầu'); requestLocationNow(); }, { once: true, capture: true });
    }
    // Đã bấm mà bị từ chối tức thì, không có hộp hỏi: iOS đang nhớ lần từ chối trước (trong phiên này)
    app.instantDeny = geoGesture && ms < 400 && app.geoPerm !== 'denied';
    app.geoDenied = true;
    if (geoWatch != null) navigator.geolocation.clearWatch(geoWatch);
    geoWatch = null;
    setGeoState('denied');
    document.dispatchEvent(new CustomEvent('vnav:geodenied'));
    return;
  }
  // 2 = không xác định được, 3 = quá thời gian: thử lại bằng định vị nhanh (Wi-Fi/mạng)
  if (!app.myPos) {
    setGeoState('weak');
    navigator.geolocation.getCurrentPosition(onPosition, () => {}, { enableHighAccuracy: false, maximumAge: 600000, timeout: 20000 });
  }
}
function startLocation(force = false) {
  if (!navigator.geolocation) { setGeoState('unsupported'); return; }
  app.geoStarted = true;
  // App ở MH chính vừa mở có thể chưa "hiện" hẳn: hỏi vị trí khi app đã hiện ra
  if (document.visibilityState !== 'visible') { document.addEventListener('visibilitychange', () => startLocation(force), { once: true }); return; }
  if (geoWatch != null && !force) return;
  if (geoWatch != null) navigator.geolocation.clearWatch(geoWatch);
  setGeoState(app.myPos ? 'ok' : 'wait');
  geoAskedAt = Date.now();
  geoLog(`yêu cầu vị trí${geoGesture ? ' (người dùng bấm)' : ''}${STANDALONE ? ' · app MH chính' : ' · Safari'}`);
  geoWatch = navigator.geolocation.watchPosition(onPosition, onGeoError,
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 25000 });
  // iOS đôi khi chỉ trả watch sau khi có 1 lần getCurrentPosition
  navigator.geolocation.getCurrentPosition(onPosition, onGeoError, { enableHighAccuracy: false, maximumAge: 60000, timeout: 15000 });
}
/** Gọi trong lúc người dùng bấm (iOS chỉ hiện hộp hỏi quyền chắc chắn khi có thao tác) */
let lastAskNow = 0;
function requestLocationNow() {
  if (Date.now() - lastAskNow < 400) return;   // nút + chạm đầu tiên cùng lúc → chỉ hỏi một lần
  lastAskNow = Date.now();
  geoGesture = true;
  app.geoDenied = false;
  startLocation(true);
  setTimeout(() => { geoGesture = false; }, 1000);
}
// Quay lại app (vd. sau khi vào Cài đặt bật vị trí): iOS đã tạm dừng theo dõi vị trí khi app ở nền → hỏi lại
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !app.geoStarted) return;
  if (!app.myPos || app.geoDenied || Date.now() - (app.lastFixAt || 0) > 30000) { geoLog('quay lại app → hỏi lại vị trí'); startLocation(true); }
});
// Quyền thay đổi (Safari hỗ trợ Permissions API từ iOS 16)
const geoPermReady = (navigator.permissions?.query({ name: 'geolocation' }) || Promise.reject()).then(ps => {
  app.geoPerm = ps.state;
  ps.onchange = () => {
    app.geoPerm = ps.state; geoLog('quyền vị trí đổi thành: ' + ps.state);
    if (ps.state === 'granted' && !app.myPos) startLocation(true);
  };
  return ps.state;
}).catch(() => 'unknown');

/**
 * Bật định vị lúc mở app.
 * App ở màn hình chính: chỉ tự hỏi khi đã có quyền. Nếu chưa, iOS có thể âm thầm từ chối yêu cầu
 * không do người dùng bấm và NHỚ lần từ chối đó cho tới khi tải lại app → lần bấm nút sau cũng
 * không hiện cửa sổ hỏi. Vì vậy đợi người dùng bấm nút 📍 (có thao tác chạm → iOS hiện hộp hỏi).
 */
async function autoStartLocation() {
  if (!navigator.geolocation) { setGeoState('unsupported'); return; }
  const perm = await geoPermReady;
  geoLog(`mở app · quyền: ${perm}${STANDALONE ? ' · app MH chính' : ' · Safari'}`);
  if (perm === 'granted' || (!STANDALONE && perm !== 'denied')) { startLocation(); return; }
  if (perm === 'denied') {
    app.geoDenied = true; setGeoState('denied');
    return;
  }
  // Chưa hỏi lần nào → chờ người dùng bấm
  setGeoState('ask');
  setTimeout(() => { if (app.geoState === 'ask') toast('Bấm nút 📍 bên phải để bật định vị', 4500); }, 1200);
}

/** Trạng thái định vị: hiện trên nút định vị và trong menu */
function setGeoState(st) {
  app.geoState = st;
  const b = $('#btnLocate');
  b.classList.toggle('denied', st === 'denied' || st === 'unsupported');
  b.classList.toggle('waiting', st === 'wait' || st === 'weak');
  b.classList.toggle('ask', st === 'ask');
  const g = document.getElementById('geoStatus');
  if (g) g.outerHTML = geoStatusHtml();
}
function geoStatusHtml() {
  const st = app.geoState || 'off';
  const txt = {
    ok: `Đã định vị · sai số ~${Math.round(app.myAccuracy || 0)} m`, wait: 'Đang tìm vị trí…', weak: 'Tín hiệu yếu – đang thử lại…',
    denied: 'Chưa cấp quyền vị trí – bấm để sửa', ask: 'Bấm để bật định vị', unsupported: 'Trình duyệt không hỗ trợ định vị', off: 'Định vị chưa bật – bấm để bật'
  }[st];
  return `<button id="geoStatus" class="geo-status ${st}" data-geo="1"><span class="gdot"></span>${txt}</button>`;
}
map.on('dragstart', e => { if (e.originalEvent) app.userMovedMap = true; });
map.on('zoomstart', e => { if (e.originalEvent) app.userMovedMap = true; });

/** Hướng dẫn sửa lỗi định vị trên iPhone */
function openLocationHelp() {
  const standalone = STANDALONE;
  const inApp = /FBAN|FBAV|Instagram|Zalo|Line\/|MicroMessenger/i.test(navigator.userAgent);
  const insecure = !window.isSecureContext;
  const stLabel = () => ({ ok: '✓ Đã có vị trí', ask: 'Chưa bật – bấm Thử lại', wait: 'Đang hỏi iPhone…', weak: 'Tín hiệu yếu – đang thử lại', denied: '✗ iPhone đang chặn vị trí', unsupported: 'Không hỗ trợ', off: 'Chưa bật' }[app.geoState || 'off']);
  const details = () => [
    `Chế độ: ${standalone ? 'app ở màn hình chính' : 'Safari'} · https: ${window.isSecureContext ? 'có' : 'KHÔNG'}`,
    `Quyền (Permissions API): ${app.geoPerm || 'không rõ'} · lỗi cuối: ${app.geoError ?? 'không'}`,
    `iOS: ${(/OS (\d+[_\d]*)/.exec(navigator.userAgent)?.[1] || '?').replace(/_/g, '.')} · VNav ${APP_VERSION}`,
    ...app.geoLog
  ].join('\n');
  const steps = standalone ? `
      <li>App ở màn hình chính được cấp quyền vị trí <b>riêng</b>, khác với Safari. Bấm <b>Thử lại</b> bên dưới – nếu iPhone hỏi “VNav muốn dùng vị trí”, chọn <b>Cho phép khi dùng ứng dụng</b>.</li>
      <li><b>Cài đặt</b> › <b>Quyền riêng tư &amp; Bảo mật</b> › <b>Dịch vụ định vị</b> → bật; kéo xuống <b>Trang web Safari</b> → <b>Khi dùng ứng dụng</b> + bật <b>Vị trí chính xác</b> (mục này áp dụng cho cả app ở màn hình chính).</li>
      <li>Nếu bấm Thử lại mà iPhone <b>không hỏi</b> và vẫn báo chặn: iPhone đã nhớ lần “Không cho phép” trước đó của app này. Giữ biểu tượng VNav › <b>Xoá Bookmark</b>, mở lại link trong Safari › Chia sẻ › <b>Thêm vào MH chính</b>, mở app và chọn <b>Cho phép</b>.</li>
      <li>Có bật giới hạn <b>Thời gian sử dụng</b>: Cài đặt › Thời gian sử dụng › Nội dung &amp; quyền riêng tư › <b>Dịch vụ định vị</b> → <b>Cho phép thay đổi</b>.</li>`
    : `
      <li><b>Cài đặt</b> › <b>Quyền riêng tư &amp; Bảo mật</b> › <b>Dịch vụ định vị</b> → bật.</li>
      <li>Cùng màn hình đó, kéo xuống <b>Trang web Safari</b> → chọn <b>Khi dùng ứng dụng</b>, bật <b>Vị trí chính xác</b>.</li>
      <li>Trong Safari, bấm <b>aA</b> (hoặc ⋯) trên thanh địa chỉ › <b>Cài đặt trang web</b> › <b>Vị trí</b> → <b>Cho phép</b>.</li>
      <li><b>Cài đặt</b> › <b>Safari</b> › <b>Vị trí</b> → <b>Hỏi</b> hoặc <b>Cho phép</b> (không để <b>Từ chối</b>).</li>`;
  const why = app.geoPerm === 'denied'
    ? `<div class="warn-box"><b>Vì sao không hiện cửa sổ hỏi quyền?</b> iPhone đang <b>chặn</b> vị trí cho ${standalone ? 'app VNav ở màn hình chính' : 'trang này'}. Khi đã chặn, iPhone sẽ không hỏi lại. Bạn cần mở quyền theo các bước dưới đây.</div>`
    : app.instantDeny
      ? `<div class="warn-box"><b>iPhone từ chối ngay mà không hỏi.</b> Thường là do iPhone nhớ một lần từ chối trước đó trong lần mở app này. Bấm <b>Tải lại app</b>, rồi bấm nút 📍 <b>trước khi làm gì khác</b>. Nếu vẫn không hỏi, làm các bước dưới đây.</div>`
      : '';
  openModal(`<div class="modal-head"><h3>📍 Bật định vị</h3><button class="ic" data-close>✕</button></div>
    <div class="geo-now ${app.geoState || 'off'}" id="lhState">Trạng thái: <b>${stLabel()}</b></div>
    ${why}
    ${insecure ? '<div class="warn-box">Trang đang mở bằng <b>http://</b>. iPhone chỉ cho định vị trên <b>https://</b> – hãy mở bằng địa chỉ https.</div>' : ''}
    ${inApp ? '<div class="warn-box">Bạn đang mở trong Zalo/Facebook – các app này thường chặn vị trí. Bấm <b>⋯</b> › <b>Mở bằng Safari</b>.</div>' : ''}
    <ol class="help-steps">${steps}
      <li>Ở trong nhà GPS có thể mất 10–30 giây.</li>
    </ol>
    <div class="row-btns"><button class="pill primary" id="lhRetry">Thử lại</button><button class="pill" id="lhReload">Tải lại app</button></div>
    <details class="tt-guide geo-tech"><summary>Chi tiết kỹ thuật (gửi cho người hỗ trợ)</summary>
      <pre id="lhLog">${escapeHtml(details())}</pre>
      <button class="pill sm" id="lhCopy">Sao chép</button>
    </details>`);
  const isOpen = () => !!$('#lhState') && !$('#modal').classList.contains('hidden');
  let closing = false;
  const refresh = () => {
    const st = $('#lhState'); if (!isOpen()) return;
    st.className = `geo-now ${app.geoState || 'off'}`; st.innerHTML = `Trạng thái: <b>${stLabel()}</b>`;
    const lg = $('#lhLog'); if (lg) lg.textContent = details();
    if (app.geoState === 'ok' && !closing) {
      closing = true;
      setTimeout(() => { if (isOpen()) { closeModal(); if (app.myPos) map.flyTo({ center: app.myPos, zoom: Math.max(map.getZoom(), 16) }); } }, 900);
    }
  };
  const timer = setInterval(() => { if (!isOpen()) clearInterval(timer); else refresh(); }, 700);
  $('#lhRetry').onclick = () => { app.userMovedMap = false; firstFix = true; requestLocationNow(); refresh(); };
  $('#lhReload').onclick = () => location.reload();
  $('#lhCopy').onclick = async () => {
    try { await navigator.clipboard.writeText(details()); toast('Đã sao chép'); } catch { toast('Không sao chép được – hãy chụp màn hình'); }
  };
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
    if (app.geoState === 'unsupported') { openLocationHelp(); return; }
    app.userMovedMap = false; firstFix = true;
    toast('Đang xác định vị trí…');
    const wasDenied = app.geoDenied;
    requestLocationNow();
    // Vẫn bị chặn ngay lập tức → mở hướng dẫn
    setTimeout(() => { if (app.geoDenied && !app.myPos) openLocationHelp(); }, wasDenied ? 900 : 1500);
    setTimeout(() => { if (!app.myPos && !app.geoDenied) toast('Chưa có tín hiệu – bấm giữ nút định vị để xem hướng dẫn'); }, 12000);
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
chipsEl.innerHTML = CATEGORIES.map(c => `<button class="chip" data-cat="${c.id}">${catIcon(c.id, 'sm')}${c.label}</button>`).join('');
chipsEl.addEventListener('click', e => {
  const b = e.target.closest('[data-cat]');
  if (!b) return;
  const cat = CATEGORIES.find(c => c.id === b.dataset.cat);
  runCategory(cat);
});

// Địa điểm có sẵn trong ô bản đồ đã tải (hiện ngay, không cần mạng)
function tilePois(cat, center, radius) {
  const { values } = catTags(cat);
  if (!values.length || !map.getSource('openmaptiles')) return [];
  let feats = [];
  try { feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'poi' }); } catch { return []; }
  const out = [];
  for (const f of feats) {
    const pr = f.properties || {};
    if (!values.includes(pr.subclass) || f.geometry?.type !== 'Point') continue;
    const lngLat = f.geometry.coordinates;
    const d = haversine(center, lngLat);
    if (d > radius) continue;
    const name = pr['name:vi'] || pr.name || cat.label;
    if (out.some(o => o.name === name && haversine(o.lngLat, lngLat) < 30)) continue;
    out.push({ name, address: '', category: cat.label, lngLat, distance: d });
  }
  return out;
}

let catRun = 0, catCtl = null;
async function runCategory(cat, center) {
  // "Gần đây" = quanh bạn nếu bản đồ đang ở gần bạn, nếu không thì quanh vùng đang xem
  const mc = [map.getCenter().lng, map.getCenter().lat];
  center = center || (app.myPos && haversine(mc, app.myPos) < 3000 ? app.myPos : mc);
  $$('.chip').forEach(c => c.classList.toggle('on', c.dataset.cat === cat.id));
  setMode('list');
  const run = ++catRun;
  catCtl?.abort(); catCtl = new AbortController();
  const signal = catCtl.signal;
  const title = `${cat.label} gần đây`, icon = catIcon(cat.id);
  const live = () => run === catRun && app.mode === 'list';
  sheet.open(`<div class="place-head"><h2 class="h-ico">${icon}${cat.label} gần đây</h2></div><div class="spinner"></div>`, { peek: 300, onClose: clearList });

  let radius = map.getZoom() > 15 ? 2000 : map.getZoom() > 13 ? 4000 : 8000;
  let items = tilePois(cat, center, radius);
  let fitted = false;
  const show = (note, loading) => {
    if (!live()) return;
    showList(title, items, icon, !fitted && items.length > 0, { note, loading, retry: () => runCategory(cat, center) });
    if (items.length) fitted = true;
  };
  if (items.length) show(`Trong bán kính ${fmtDist(radius)}`, true);

  let anyOk = false;
  for (let step = 0; step < 3; step++) {
    const r0 = radius;
    const add = r => { anyOk = true; items = mergeNearby(items, r); show(`Trong bán kính ${fmtDist(r0)}`, true); };
    await Promise.allSettled([
      nearbyOverpass(cat, center, radius, signal).then(add),
      nearbyNominatim(cat, center, radius, signal).then(add)
    ]);
    if (!live()) return;
    if (items.length >= 6 || radius >= 30000) break;
    // Ít kết quả (thường gặp ở các tỉnh) → mở rộng bán kính
    radius = Math.min(radius * 3, 30000);
    items = mergeNearby(items, tilePois(cat, center, radius));
    show(`Ít kết quả – đang tìm rộng hơn (${fmtDist(radius)})…`, true);
  }
  if (!live()) return;
  if (!anyOk && !items.length) {
    sheet.open(`<div class="place-head"><h2 class="h-ico">${icon}${cat.label}</h2></div>
      <div class="empty">Không tải được dữ liệu – máy chủ bản đồ đang bận hoặc mạng yếu.<br><button class="pill primary" id="catRetry" style="margin-top:12px">Thử lại</button></div>`, { peek: 260, onClose: clearList });
    $('#catRetry').onclick = () => runCategory(cat, center);
    return;
  }
  show(`${items.length ? 'Trong' : 'Đã tìm trong'} bán kính ${fmtDist(radius)}${anyOk ? '' : ' · máy chủ không phản hồi, chỉ có dữ liệu trên bản đồ đã tải'}`, false);
}

function clearList() {
  catCtl?.abort();
  core.setData('pois', null);
  $$('.chip').forEach(c => c.classList.remove('on'));
  app.list = null;
  if (app.mode === 'list') setMode('browse');
}

function showList(title, items, icon = PIN_ICO, fit = true, opts = {}) {
  const sameList = app.mode === 'list' && app.listTitle === title && sheet.isOpen;
  const scroll = sameList ? (sheet.body?.scrollTop || 0) : 0;
  app.list = items; app.listTitle = title; app.listIcon = icon;
  core.setData('pois', { type: 'FeatureCollection', features: items.map((p, i) => ({ type: 'Feature', properties: { i, name: p.name }, geometry: { type: 'Point', coordinates: p.lngLat } })) });
  if (items.length && fit) {
    const b = bboxOf(items.slice(0, 25).map(p => p.lngLat));
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 130, bottom: 320, left: 40, right: 40 }, maxZoom: 16 });
  }
  const sub = [`${items.length} kết quả`, opts.note].filter(Boolean).join(' · ');
  const empty = opts.loading ? '' : `<div class="empty">Không tìm thấy kết quả nào quanh đây.<br><small>Bản đồ mở (OpenStreetMap) ở khu vực này chưa có dữ liệu loại địa điểm này. Bạn có thể kéo bản đồ sang nơi khác rồi bấm lại, hoặc tự bổ sung trên openstreetmap.org để mọi người cùng dùng.</small>${opts.retry ? '<br><button class="pill" id="catRetry" style="margin-top:12px">Thử lại</button>' : ''}</div>`;
  const html = `<div class="place-head"><h2>${escapeHtml(title)}</h2><div class="cat">${escapeHtml(sub)}</div></div>
    ${items.length ? items.map((p, i) => placeItem(p, icon, `data-li="${i}"`)).join('') : empty}${opts.loading ? '<div class="spinner"></div>' : ''}`;
  sheet.open(html, { peek: 300, full: sameList && sheet.el.classList.contains('full'), onClose: clearList });
  if (scroll && sheet.body) sheet.body.scrollTop = scroll;
  if (opts.retry && document.getElementById('catRetry')) document.getElementById('catRetry').onclick = opts.retry;
  sheet.body.onclick = e => {
    const it = e.target.closest('[data-li]');
    if (it) selectPlace(items[+it.dataset.li], { keepList: true });
  };
}

function placeItem(p, icon, attrs = '') {
  const sub = [p.category, p.address].filter(Boolean).join(' · ');
  const approx = p.approx ? `<span class="approx">≈ Vị trí gần đúng</span>` : '';
  return `<button class="item" ${attrs}><div class="ico">${icon}</div><div class="txt"><div class="t1">${escapeHtml(p.name)}</div><div class="t2">${approx}${escapeHtml(sub)}</div></div>${p.distance != null ? `<div class="dist">${fmtDist(p.distance)}</div>` : ''}</button>`;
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

// Kết quả hiển thị theo nhóm: Lịch sử → Gần bạn → Nơi nổi tiếng → Xa hơn → Kết quả khác (xem rank.js)
function renderRanked(ranked, { loading = false, q = '' } = {}) {
  app.searchResults = ranked.map(x => x.place);
  const hereLabel = app.myPos ? 'Gần bạn' : 'Gần khu vực đang xem';
  let html = '', last = null;
  ranked.forEach((x, i) => {
    if (x.tier !== last) {
      last = x.tier;
      const t = x.tier === 'near' ? hereLabel : TIERS.find(t => t.id === x.tier).title;
      html += `<div class="section-title tier-${x.tier}">${t}</div>`;
    }
    const icon = x.tier === 'history' ? (x.src === 'saved' ? STAR_ICO : CLOCK_ICO) : PIN_ICO;
    html += placeItem(x.place, icon, `data-sr="${i}"`);
  });
  if (loading) html += '<div class="spinner"></div>';
  else if (!ranked.length) html = `<div class="empty">Không tìm thấy “${escapeHtml(q)}”.<br>Thử nhập địa chỉ đầy đủ hơn, ví dụ: “35 Tràng Tiền, Hoàn Kiếm, Hà Nội”.</div>`;
  $('#results').innerHTML = html;
}
const searchNear = () => app.myPos || [map.getCenter().lng, map.getCenter().lat];

const doSearch = debounce(async (q) => {
  searchCtl?.abort(); searchCtl = new AbortController();
  const near = searchNear();
  try {
    const res = await searchPlaces(q, near, searchCtl.signal);
    if (qEl.value.trim() !== q) return;
    const ranked = res.length === 1 && res[0].type === 'coord'
      ? [{ place: res[0], tier: 'near' }]
      : rankResults({ q, near, results: res, history: store.history, saved: store.places.saved });
    renderRanked(ranked, { q });
  } catch (e) {
    if (e.name !== 'AbortError') {
      const hist = matchHistory(q, store.history, store.places.saved, near);
      renderRanked(hist, { q });
      $('#results').insertAdjacentHTML('beforeend', '<div class="empty">Lỗi kết nối khi tìm kiếm.</div>');
    }
  }
}, 320);

qEl.addEventListener('input', () => {
  const q = qEl.value.trim();
  $('#btnClear').classList.toggle('hidden', !q);
  if (q.length < 2) { renderRecent(); return; }
  // Lịch sử hiện ngay khi gõ, kết quả trên mạng nối vào sau
  renderRanked(matchHistory(q, store.history, store.places.saved, searchNear()), { loading: true, q });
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
  btns.push(`<button class="qbtn" data-q="home">${tint('home', '#1a73e8', 'sm')}${h ? 'Nhà' : 'Đặt Nhà'}</button>`);
  btns.push(`<button class="qbtn" data-q="work">${tint('work', '#8e44ad', 'sm')}${w ? 'Công ty' : 'Đặt Công ty'}</button>`);
  if (!app.pick) CATEGORIES.slice(0, 6).forEach(c => btns.push(`<button class="qbtn" data-q="cat:${c.id}">${catIcon(c.id, 'sm')}${c.label}</button>`));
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
  if (saved.length) html += `<div class="section-title">Đã lưu</div>` + saved.map((p, i) => placeItem(p, STAR_ICO, `data-sv="${i}"`)).join('');
  if (hist.length) html += `<div class="section-title">Gần đây <button id="btnClearHist">Xoá</button></div>` + hist.map((p, i) => placeItem(p, CLOCK_ICO, `data-hi="${i}"`)).join('');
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
  const { name, address, fullAddress, category, lngLat, osm, ref, phone, website, hours, approx, approxNote } = p;
  return { name, address, fullAddress, category, lngLat, osm, ref, phone, website, hours, approx, approxNote };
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
  if (p.approxNote) rows.push(['⚠️', `<b>Vị trí gần đúng.</b> ${escapeHtml(p.approxNote)}`]);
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
    CATEGORIES.map(c => `<button class="item" data-nc="${c.id}"><div class="ico bare">${catIcon(c.id)}</div><div class="txt"><div class="t1">${c.label}</div></div></button>`).join(''), { peek: 360 });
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
  if (!map.isStyleLoaded()) { map.once('idle', applyTrafficLayer); return; }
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
    <div class="section-title">Giọng nói & cảnh báo</div>
    <div class="toggles">
      ${toggleRow('voice', '🔊', 'Chỉ đường bằng giọng nói', 'Tiếng Việt', s.voice)}
      <div class="trow"><span class="tico">⏩</span><span class="tl">Tốc độ đọc</span><input type="range" min="0.7" max="1.4" step="0.1" value="${s.voiceRate}" data-key="voiceRate"><output>${s.voiceRate}</output><button class="pill sm" id="btnTestVoice">Nghe</button></div>
      ${toggleRow('cameraWarn', '📷', 'Cảnh báo camera & nguy hiểm', 'Đọc khi đến gần', s.cameraWarn)}
      ${toggleRow('trafficVoice', '📢', 'Báo tắc đường phía trước', '', s.trafficVoice)}
      <div class="trow"><span class="tico">⚠️</span><span class="tl">Báo quá tốc độ<small>khi vượt giới hạn N km/h</small></span><input type="range" min="0" max="15" step="1" value="${s.overspeedTolerance}" data-key="overspeedTolerance"><output>${s.overspeedTolerance}</output></div>
    </div>
    <div class="section-title">Tìm đường</div>
    <div class="toggles">
      <div class="trow"><span class="tico">🏁</span><span class="tl">Ưu tiên</span>
        <select data-key="routePref" class="sel-sm">
          <option value="fastest" ${s.routePref !== 'shortest' ? 'selected' : ''}>Nhanh nhất</option>
          <option value="shortest" ${s.routePref === 'shortest' ? 'selected' : ''}>Ngắn nhất</option>
        </select></div>
      ${toggleRow('traffic', '🚦', 'Tính đến tắc đường', 'Giờ cao điểm + báo cáo tắc + dữ liệu trực tiếp', s.traffic)}
    </div>
    <div class="section-title">Giao thông trực tiếp (TomTom)</div>
    <div class="tt-card">
      <div class="tt-state" id="ttState">${s.tomtomKey ? 'Đã nhập key – bấm “Kiểm tra” để thử' : 'Chưa có key – VNav đang dùng <b>dự báo giờ cao điểm</b> và <b>báo cáo tắc</b>. Thêm key miễn phí để có tốc độ xe thực tế.'}</div>
      <div class="tt-row"><input type="text" id="ttKey" data-key="tomtomKey" value="${escapeHtml(s.tomtomKey)}" placeholder="Dán API key TomTom vào đây" autocapitalize="off" autocorrect="off" spellcheck="false"><button class="pill primary" id="btnTestKey">Kiểm tra</button></div>
      <details class="tt-guide" ${s.tomtomKey ? '' : 'open'}><summary>Cách lấy key miễn phí (2 phút)</summary>
        <ol class="help-steps">
          <li>Mở <a href="https://developer.tomtom.com/" target="_blank" rel="noopener">developer.tomtom.com</a> › <b>Register</b> – đăng ký bằng email.</li>
          <li>Mở email xác nhận, đăng nhập lại.</li>
          <li>Vào <b>Dashboard</b> › <b>API keys</b>: tài khoản mới đã có sẵn một key (hoặc bấm <b>Create key</b>, chọn đủ các API, trong đó có <b>Traffic API</b>).</li>
          <li>Bấm biểu tượng copy cạnh key, quay lại đây, dán vào ô trên rồi bấm <b>Kiểm tra</b>.</li>
        </ol>
        <div class="muted">Gói miễn phí giới hạn số lượt gọi mỗi ngày, đủ cho dùng cá nhân. Key chỉ lưu trên máy bạn.</div>
      </details>
    </div>
    <details class="adv"><summary>Nâng cao</summary>
      <div class="toggles">
        <div class="trow col"><span class="tl">Bộ tìm đường<small>VNav tự tính tuyến trên máy (A*, tới ~60 km cho ô tô/xe máy); xa hơn tự dùng máy chủ OSRM.</small></span>
          <select data-key="routeEngine">
            <option value="vnav" ${s.routeEngine !== 'osrm' ? 'selected' : ''}>VNav – tự tính trên máy</option>
            <option value="osrm" ${s.routeEngine === 'osrm' ? 'selected' : ''}>Máy chủ OSRM</option>
          </select></div>
        <div class="trow col"><span class="tl">Nguồn địa chỉ<small>Vietmap/Goong có số nhà, ngõ/hẻm chi tiết hơn – cần API key của bạn.</small></span>
          <select data-key="geocoder">
            <option value="osm" ${s.geocoder === 'osm' ? 'selected' : ''}>OpenStreetMap (miễn phí)</option>
            <option value="vietmap" ${s.geocoder === 'vietmap' ? 'selected' : ''}>Vietmap (cần key)</option>
            <option value="goong" ${s.geocoder === 'goong' ? 'selected' : ''}>Goong (cần key)</option>
          </select>
          <input type="text" data-key="geoKey" value="${escapeHtml(s.geoKey)}" placeholder="API key địa chỉ" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
        <div class="trow col"><span class="tl">Style bản đồ tuỳ chỉnh<small>URL style MapLibre (Vietmap, MapTiler…). Để trống = mặc định.</small></span>
          <input type="text" data-key="customStyle" value="${escapeHtml(s.customStyle)}" placeholder="https://…/style.json?key=…" autocapitalize="off" autocorrect="off"></div>
        <div class="trow"><span class="tico">🎮</span><span class="tl">Tốc độ mô phỏng (km/h)</span><input type="range" min="10" max="120" step="5" value="${s.simSpeed}" data-key="simSpeed"><output>${s.simSpeed}</output></div>
        <div class="trow"><span class="tico">🧹</span><span class="tl">Xoá báo cáo tắc đường</span><button class="pill" id="btnClearJams">Xoá</button></div>
        <div class="trow"><span class="tico">🗑️</span><span class="tl">Xoá lịch sử tìm kiếm</span><button class="pill" id="btnClearH">Xoá</button></div>
        <div class="trow"><span class="tico">♻️</span><span class="tl">Đặt lại toàn bộ<small>Xoá mọi dữ liệu trên máy</small></span><button class="pill danger" id="btnReset">Đặt lại</button></div>
      </div>
    </details>`, () => { if (store.s.customStyle !== prevStyle) core.setMapType(core.mapType); });
  $('#btnTestVoice').onclick = () => speak('Sau 300 mét, rẽ phải vào phố Tràng Tiền. Phía trước có camera giám sát tốc độ.', { force: true, interrupt: true });
  $('#btnClearH').onclick = () => { store.clearHistory(); toast('Đã xoá lịch sử'); };
  $('#btnClearJams').onclick = () => { localStorage.removeItem('vnav.jams'); toast('Đã xoá báo cáo tắc đường'); };
  $('#btnReset').onclick = () => { if (confirm('Xoá toàn bộ dữ liệu và cài đặt?')) store.reset(); };
  $('#btnTestKey').onclick = () => testTomTomKey($('#ttKey').value.trim());
}

/** Kiểm tra API key TomTom bằng một lượt gọi flowSegmentData tại tâm bản đồ */
async function testTomTomKey(key) {
  const st = $('#ttState');
  if (!key) { st.className = 'tt-state bad'; st.innerHTML = 'Hãy dán key vào ô trước.'; return; }
  store.set('tomtomKey', key);
  st.className = 'tt-state'; st.textContent = 'Đang kiểm tra…';
  const c = app.myPos || [map.getCenter().lng, map.getCenter().lat];
  try {
    const r = await fetch(`https://api.tomtom.com/traffic/services/4/flowSegmentData/relative0/10/json?point=${c[1]},${c[0]}&unit=KMPH&key=${encodeURIComponent(key)}`);
    if (r.status === 401 || r.status === 403) {
      st.className = 'tt-state bad';
      st.innerHTML = '✗ Key không hợp lệ hoặc chưa được bật <b>Traffic API</b>. Kiểm tra lại trong Dashboard › API keys.';
      return;
    }
    if (r.status === 429) { st.className = 'tt-state bad'; st.textContent = '✗ Key đã hết lượt gọi hôm nay – thử lại ngày mai.'; return; }
    let msg = '✓ Key hoạt động.';
    if (r.ok) {
      const f = (await r.json()).flowSegmentData;
      if (f) msg += ` Đoạn đường gần đây: ${Math.round(f.currentSpeed)}/${Math.round(f.freeFlowSpeed)} km/h.`;
    } else if (r.status !== 400) throw new Error('HTTP ' + r.status);
    st.className = 'tt-state ok';
    st.innerHTML = msg + ' Đã bật lớp <b>Giao thông trực tiếp</b> trên bản đồ.';
    store.set('trafficLayer', true);
    applyTrafficLayer();
  } catch {
    st.className = 'tt-state bad';
    st.textContent = '✗ Không kết nối được TomTom – kiểm tra mạng rồi thử lại.';
  }
}

function openSaved() {
  closeDrawer();
  const sv = store.places.saved;
  if (!sv.length) { toast('Chưa có địa điểm đã lưu'); return; }
  showList('Địa điểm đã lưu', sv.map(p => ({ ...p, distance: app.myPos ? haversine(app.myPos, p.lngLat) : undefined })), STAR_ICO);
}
function openHistory() {
  closeDrawer();
  if (!store.history.length) { toast('Chưa có lịch sử'); return; }
  showList('Gần đây', store.history, CLOCK_ICO);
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
    <div class="note" style="color:var(--fg)"><b>VNav</b> ${APP_VERSION} – bản đồ & dẫn đường cho Việt Nam, chạy trên trình duyệt và cài được lên iPhone.</div>
    <div class="note"><b>Nguồn dữ liệu (mở, miễn phí):</b><br>
      • Bản đồ: © OpenStreetMap contributors, OpenFreeMap (OpenMapTiles)<br>
      • Vệ tinh: Esri World Imagery<br>
      • Địa hình: OpenTopoMap, AWS Terrain Tiles (Mapzen)<br>
      • Chỉ đường: thuật toán A* riêng của VNav trên dữ liệu OpenStreetMap; dự phòng OSRM (routing.openstreetmap.de – FOSSGIS)<br>
      • Giao thông trực tiếp (tuỳ chọn): TomTom Traffic<br>
      • Tìm kiếm: Photon (Komoot), Nominatim<br>
      • Biển báo, camera, giới hạn tốc độ: OpenStreetMap qua Overpass API<br>
      • Thời tiết, độ cao: Open-Meteo<br><br>
      Bản đồ luôn thể hiện <b>quần đảo Hoàng Sa và Trường Sa thuộc chủ quyền Việt Nam</b>.<br><br>
      Lưu ý: dữ liệu cộng đồng có thể chưa đầy đủ; tắc đường thời gian thực chỉ có khi nhập API key TomTom. Luôn quan sát và tuân thủ biển báo thực tế.<br><br>
      <b>Quyền riêng tư:</b> VNav không có máy chủ riêng và không thu thập dữ liệu của bạn. Vị trí, lịch sử, địa điểm đã lưu chỉ nằm trên máy. Toạ độ chỉ được gửi tới các dịch vụ bản đồ ở trên khi cần tìm kiếm / chỉ đường.</div>`);
}

// ---- Trợ giúp ----
function openHelp() {
  closeDrawer();
  const standalone = STANDALONE;
  const rows = [
    ['loc', 'pin', '#d93025', 'Định vị không hoạt động?', 'Cách bật vị trí trên iPhone'],
    ['diag', 'pulse', '#188038', 'Kiểm tra dịch vụ & thiết bị', 'Bản đồ, tìm đường, GPS, giọng nói…'],
    ...(standalone ? [] : [['install', 'phone', '#1a73e8', 'Cài lên màn hình chính', 'Chạy toàn màn hình như app thật']]),
    ['tour', 'replay', '#f29900', 'Xem lại hướng dẫn', ''],
    ['about', 'info', '#5f6368', 'Giới thiệu & nguồn dữ liệu', `Phiên bản ${APP_VERSION}`]
  ];
  openModal(`<div class="modal-head"><h3>Trợ giúp</h3><button class="ic" data-close>✕</button></div>
    <div class="mlist">${rows.map(([k, ic, col, t, sub]) => menuRow(k, ic, col, t, sub)).join('')}</div>`);
  $('#modalCard').onclick = e => {
    const k = e.target.closest('[data-mi]')?.dataset.mi;
    if (!k) return;
    closeModal();
    ({ loc: openLocationHelp, diag: openDiagnostics, install: openInstall, tour: showOnboarding, about: openAbout })[k]();
  };
}

// ---- Drawer ----
function menuRow(k, ic, col, t, sub) {
  return `<button class="mrow" data-mi="${k}"><span class="mic" style="--c:${col}">${svgIcon(ic)}</span><span class="mtx"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="chev">›</span></button>`;
}
const MENU = {
  home: () => goPlace('home'), work: () => goPlace('work'), saved: openSaved, recent: openHistory,
  dir: () => { closeDrawer(); openDirections(null); }, drive: startDrive, measure: startMeasure,
  layers: () => { closeDrawer(); openLayers(); }, legend: openLegend, share: shareMyLocation,
  settings: openSettings, help: openHelp
};
function renderDrawer() {
  const pl = store.places;
  const tile = (k, ic, col, t, sub) => `<button class="qtile" data-mi="${k}"><span class="mic" style="--c:${col}">${svgIcon(ic)}</span><b>${t}</b><small>${sub}</small></button>`;
  $('#drawerNav').innerHTML = `
    <div class="qtiles">
      ${tile('home', 'home', '#1a73e8', 'Nhà', pl.home ? 'Chỉ đường' : 'Chưa đặt')}
      ${tile('work', 'work', '#8e44ad', 'Công ty', pl.work ? 'Chỉ đường' : 'Chưa đặt')}
      ${tile('saved', 'star', '#f29900', 'Đã lưu', pl.saved.length ? pl.saved.length + ' nơi' : 'Trống')}
      ${tile('recent', 'clock', '#00897b', 'Gần đây', store.history.length ? store.history.length + ' mục' : 'Trống')}
    </div>
    <div class="msec">Đi đường</div>
    ${menuRow('dir', 'route', '#1a73e8', 'Chỉ đường', 'Ô tô, xe máy, xe đạp, đi bộ')}
    ${menuRow('drive', 'car', '#188038', 'Lái xe', 'Cảnh báo camera, tốc độ, biển báo')}
    ${menuRow('measure', 'ruler', '#f29900', 'Đo khoảng cách', '')}
    <div class="msec">Bản đồ</div>
    ${menuRow('layers', 'layers', '#00897b', 'Kiểu bản đồ & 3D', 'Vệ tinh, địa hình, toà nhà, giao thông')}
    ${menuRow('legend', 'sign', '#d93025', 'Biển báo & camera', 'Giải thích các ký hiệu')}
    ${menuRow('share', 'share', '#8e44ad', 'Chia sẻ vị trí của tôi', '')}
    <div class="msec">Ứng dụng</div>
    ${menuRow('settings', 'sliders', '#5f6368', 'Cài đặt', 'Giọng nói, tìm đường, key TomTom')}
    ${menuRow('help', 'help', '#5f6368', 'Trợ giúp', 'Định vị, kiểm tra dịch vụ, cài app')}
    <div class="dfoot">VNav ${APP_VERSION} · Dữ liệu © OpenStreetMap</div>`;
  const head = $('#drawerGeo');
  if (head) head.innerHTML = geoStatusHtml();
}
$('#drawer').addEventListener('click', e => {
  if (e.target.closest('[data-geo]')) {
    closeDrawer();
    if (app.myPos) { app.userMovedMap = false; map.flyTo({ center: app.myPos, zoom: Math.max(map.getZoom(), 16) }); }
    else if (app.geoDenied || app.geoState === 'unsupported') openLocationHelp();
    else { requestLocationNow(); openLocationHelp(); }
    return;
  }
  const k = e.target.closest('[data-mi]')?.dataset.mi;
  if (k && MENU[k]) MENU[k]();
});
function openDrawer() { renderDrawer(); $('#drawer').classList.add('open'); $('#scrim').classList.add('show'); }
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
  app.userMovedMap = true;
  const p = { name: decodeURIComponent(m[3] || '') || 'Địa điểm được chia sẻ', lngLat: [+m[2], +m[1]], address: '' };
  core.ready.then(() => { map.jumpTo({ center: p.lngLat, zoom: 16 }); selectPlace(p, { fly: false }); });
}

// Phím tắt từ biểu tượng app (manifest shortcuts): ?go=home | work | drive
function openFromShortcut() {
  const go = new URLSearchParams(location.search).get('go');
  if (!go) return;
  app.userMovedMap = true;
  history.replaceState(null, '', location.pathname + location.hash);
  core.ready.then(() => setTimeout(() => {
    if (go === 'home' || go === 'work') goPlace(go);
    else if (go === 'drive') startDrive();
  }, 600));
}

const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;

update3DButton();
openFromHash();
openFromShortcut();
core.ready.then(() => { loadWeather(); });

if (!localStorage.getItem('vnav.onboarded')) showOnboarding();
else {
  autoStartLocation();
  // Gợi ý cài đặt trên iPhone (chỉ hiện một lần)
  if (isIOS && !standalone && !localStorage.getItem('vnav.installHint')) {
    localStorage.setItem('vnav.installHint', '1');
    setTimeout(openInstall, 2500);
  }
}

// ====================================================================
//  Hướng dẫn lần đầu
// ====================================================================
function showOnboarding() {
  const el = $('#onboard');
  const slides = [
    () => `<div class="ob-art"><img src="icons/icon-192.png" alt=""></div>
      <h2>Chào mừng đến VNav</h2>
      <p>Bản đồ và dẫn đường cho Việt Nam, dùng như Google Maps.</p>
      <ul class="ob-list">
        <li><span>🗺️</span><span><b>Bản đồ 2D / 3D</b><small>Vệ tinh, địa hình núi 3D, toà nhà 3D, Hoàng Sa – Trường Sa (Việt Nam)</small></span></li>
        <li><span>🧭</span><span><b>Tự tìm đường trên máy</b><small>Ô tô, xe máy, xe đạp, đi bộ · Nhanh nhất / Ngắn nhất · tránh thu phí, phà</small></span></li>
        <li><span>📷</span><span><b>Cảnh báo camera, biển báo, tốc độ</b><small>Đọc bằng giọng nói tiếng Việt khi đến gần</small></span></li>
        <li><span>🚦</span><span><b>Thông báo tắc đường</b><small>Tô màu tuyến, cảnh báo phía trước, đề xuất đường tránh</small></span></li>
      </ul>`,
    () => `<div class="ob-art">📍</div>
      <h2>Cho phép truy cập vị trí</h2>
      <p>VNav cần vị trí để hiện bạn trên bản đồ, chỉ đường và cảnh báo camera. Vị trí chỉ dùng trên máy của bạn.</p>
      <p><small>Khi iPhone hỏi, chọn <b>“Cho phép khi dùng ứng dụng”</b> và bật <b>Vị trí chính xác</b>.</small></p>
      <div id="obGeo">${app.myPos ? '<div class="ob-ok">✓ Đã xác định được vị trí</div>' : ''}</div>`,
    () => isIOS && !standalone
      ? `<div class="ob-art">📲</div>
        <h2>Cài VNav lên màn hình chính</h2>
        <p>Để VNav chạy toàn màn hình như app thật:</p>
        <ul class="ob-list">
          <li><span>1</span><span>Bấm nút <b>Chia sẻ</b> ⬆︎ ở thanh dưới của Safari</span></li>
          <li><span>2</span><span>Chọn <b>“Thêm vào MH chính”</b></span></li>
          <li><span>3</span><span>Mở VNav từ biểu tượng trên màn hình chính</span></li>
        </ul>`
      : `<div class="ob-art">🎉</div>
        <h2>Sẵn sàng!</h2>
        <p>Chạm vào ô tìm kiếm để bắt đầu, hoặc chạm giữ trên bản đồ để chọn một điểm.</p>
        <p><small>Mẹo: Menu ☰ › <b>Kiểm tra dịch vụ & thiết bị</b> để xem mọi chức năng có hoạt động trên máy bạn không.</small></p>`
  ];
  let i = 0;
  const render = () => {
    const last = i === slides.length - 1;
    el.innerHTML = `<div class="ob-body">${slides[i]()}</div>
      <div class="ob-dots">${slides.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="ob-actions">
        ${i === 1 && !app.myPos ? '<button class="pill primary" data-ob="geo">Cho phép vị trí</button><button class="ob-skip" data-ob="next">Để sau</button>'
          : `<button class="pill primary" data-ob="${last ? 'done' : 'next'}">${last ? 'Bắt đầu dùng VNav' : 'Tiếp tục'}</button>${i === 0 ? '<button class="ob-skip" data-ob="done">Bỏ qua</button>' : ''}`}
      </div>`;
  };
  const finish = () => {
    localStorage.setItem('vnav.onboarded', '1');
    localStorage.setItem('vnav.installHint', '1');
    el.classList.add('hidden');
    el.innerHTML = '';
    startLocation();
    document.removeEventListener('vnav:firstfix', onFix);
    document.removeEventListener('vnav:geodenied', onDenied);
  };
  const onFix = () => { if (i === 1) { const g = document.getElementById('obGeo'); if (g) g.innerHTML = '<div class="ob-ok">✓ Đã xác định được vị trí</div>'; setTimeout(() => { if (i === 1) { i++; render(); } }, 900); } };
  const onDenied = () => { const g = document.getElementById('obGeo'); if (g) g.innerHTML = '<p style="color:var(--danger)">Chưa được cấp quyền vị trí. Bật lại trong Cài đặt › Quyền riêng tư › Dịch vụ định vị › Safari (hoặc VNav).</p>'; };
  document.addEventListener('vnav:firstfix', onFix);
  document.addEventListener('vnav:geodenied', onDenied);
  el.onclick = e => {
    const b = e.target.closest('[data-ob]');
    if (!b) return;
    const a = b.dataset.ob;
    if (a === 'geo') { requestLocationNow(); b.textContent = 'Đang chờ iPhone hỏi quyền…'; b.disabled = true; if (app.geoDenied) onDenied(); return; }
    if (a === 'next') { i++; render(); }
    if (a === 'done') finish();
  };
  render();
  el.classList.remove('hidden');
}

// ====================================================================
//  Mất mạng / có bản cập nhật
// ====================================================================
function updateNet() { $('#netBar').classList.toggle('hidden', navigator.onLine); }
window.addEventListener('online', () => { updateNet(); toast('Đã có mạng trở lại'); loadViewData(); });
window.addEventListener('offline', updateNet);
updateNet();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => { if (nw.state === 'activated' && hadController) showUpdateBar(); });
    });
    // Kiểm tra bản mới khi mở lại app và mỗi giờ
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    setInterval(() => reg.update().catch(() => {}), 3600 * 1000);
  }).catch(() => {});
}
function showUpdateBar() {
  if (app.mode === 'nav') { setTimeout(showUpdateBar, 60000); return; } // không làm phiền khi đang dẫn đường
  $('#updateBar').classList.remove('hidden');
}
$('#btnUpdate').addEventListener('click', () => location.reload());

// ====================================================================
//  Kiểm tra dịch vụ & thiết bị (chạy thật trên máy người dùng)
// ====================================================================
async function openDiagnostics() {
  closeDrawer();
  const c = app.myPos || [105.8522, 21.0285]; // mặc định Hồ Gươm
  const near = [c[0] + 0.006, c[1] + 0.004];
  const z = 12, n = 2 ** z;
  const tx = Math.floor((c[0] + 180) / 360 * n);
  const ty = Math.floor((1 - Math.log(Math.tan(c[1] * Math.PI / 180) + 1 / Math.cos(c[1] * Math.PI / 180)) / Math.PI) / 2 * n);
  const tile = u => u.replace('{z}', z).replace('{x}', tx).replace('{y}', ty);
  const reach = async u => { await fetch(u, { mode: 'no-cors', cache: 'no-store' }); return 'kết nối được'; };
  const json = async (u, chk) => { const j = await fetchJSON(u, { timeout: 15000 }); if (chk && !chk(j)) throw new Error('dữ liệu trả về không đúng'); return null; };
  const voices = () => (window.speechSynthesis?.getVoices() || []).filter(v => /^vi/i.test(v.lang));
  const checks = [
    ['🗺️', 'Bản đồ nền (OpenFreeMap)', () => json(SOURCES.styleStandard, j => j.layers?.length)],
    ['🛰️', 'Ảnh vệ tinh (Esri)', () => reach(tile(SOURCES.satellite))],
    ['⛰️', 'Bản đồ địa hình (OpenTopoMap)', () => reach(tile(SOURCES.topo[0]))],
    ['🏔️', 'Độ cao cho 3D (AWS Terrain)', () => reach(tile(SOURCES.dem))],
    ['🔎', 'Tìm kiếm (Photon)', () => json(`${SOURCES.photon}?q=${encodeURIComponent('Hồ Gươm')}&limit=1`, j => j.features)],
    ['🏠', 'Địa chỉ (Nominatim)', () => json(`${SOURCES.nominatim}/reverse?format=jsonv2&lat=${c[1]}&lon=${c[0]}&accept-language=vi`, j => j.display_name || j.error)],
    ['🛣️', 'Dữ liệu đường, camera (Overpass)', async () => { const j = await overpass(`[out:json][timeout:20];way(around:150,${c[1]},${c[0]})["highway"];out ids 5;`); return `${j.elements.length} đoạn đường quanh bạn`; }],
    ['🧭', 'Tự tìm đường trên máy (A*)', async () => {
      const r = (await findRoutes([c, near], 'car', { engine: 'vnav', traffic: false, reroute: true }))[0];
      if (r.engine !== 'vnav') throw new Error('Đã phải dùng máy chủ: ' + (r.note || ''));
      return `${fmtDist(r.distance)}, ${r.steps.length} bước · đồ thị ${r.graphSize.arcs.toLocaleString('vi-VN')} cạnh · ${r.computeMs} ms`;
    }],
    ['🖥️', 'Chỉ đường dự phòng (OSRM)', () => json(`${SOURCES.routing.car}/${c[0]},${c[1]};${near[0]},${near[1]}?overview=false`, j => j.code === 'Ok')],
    ['🌤️', 'Thời tiết, độ cao (Open-Meteo)', () => json(`${SOURCES.weather}?latitude=${c[1]}&longitude=${c[0]}&current=temperature_2m`, j => j.current)],
    ...(store.s.tomtomKey ? [['🚦', 'Giao thông trực tiếp (TomTom)', () => json(`https://api.tomtom.com/traffic/services/4/flowSegmentData/relative0/10/json?point=${c[1]},${c[0]}&unit=KMPH&key=${encodeURIComponent(store.s.tomtomKey)}`, j => j.flowSegmentData)]] : []),
    ['📍', 'Định vị GPS', async () => {
      if (!window.isSecureContext) throw new Error('Trang phải mở bằng https:// thì iPhone mới cho định vị');
      if (app.geoDenied) throw new Error('iPhone đang chặn vị trí – Menu › Trợ giúp › Định vị không hoạt động?');
      if (!app.myPos) throw new Error(app.geoError === 3 ? 'Quá thời gian chờ GPS – ra chỗ thoáng rồi thử lại' : app.geoError === 2 ? 'Không xác định được vị trí – bật Wi-Fi/GPS rồi thử lại' : 'Chưa có vị trí – bấm nút định vị để bật');
      return `sai số ~${Math.round(app.myAccuracy || 0)} m`;
    }],
    ['🗣️', 'Giọng đọc tiếng Việt', async () => {
      if (!('speechSynthesis' in window)) throw new Error('Trình duyệt không hỗ trợ đọc');
      const v = voices();
      if (!v.length) throw new Error('Chưa có giọng tiếng Việt – Cài đặt › Trợ năng › Nội dung được đọc › Giọng nói › Tiếng Việt');
      return v[0].name;
    }],
    ['📲', 'Chạy như app (màn hình chính)', async () => { if (!standalone) throw new Error('Đang mở trong trình duyệt – Chia sẻ › Thêm vào MH chính'); return 'đã cài'; }],
    ['💾', 'Chạy ngoại tuyến (bộ nhớ đệm)', async () => { if (!navigator.serviceWorker?.controller) throw new Error('Chưa bật – mở lại app một lần nữa'); return 'đã bật'; }]
  ];
  openModal(`<div class="modal-head"><h3>Kiểm tra dịch vụ & thiết bị</h3><button class="ic" data-close>✕</button></div>
    <div class="diag">${checks.map(([ico, name], i) => `<div class="diag-row" id="dg${i}"><span class="st">⏳</span><span class="nm">${ico} ${name}<small></small></span><span class="ms"></span></div>`).join('')}</div>
    <div class="diag-sum" id="dgSum">Đang kiểm tra… (thử thật tới từng máy chủ từ điện thoại của bạn)</div>`);
  let ok = 0, bad = [];
  await Promise.all(checks.map(async ([, name, fn], i) => {
    const t0 = performance.now();
    let res, err;
    try { res = await fn(); } catch (e) { err = e; }
    const row = document.getElementById('dg' + i);
    if (!row) return;
    row.querySelector('.st').textContent = err ? '❌' : '✅';
    const em = !err ? '' : err.name === 'AbortError' ? 'Quá thời gian chờ'
      : /Failed to fetch|Load failed|NetworkError|network/i.test(err.message || '') ? 'Không kết nối được máy chủ'
      : (err.message || 'Lỗi kết nối').replace(/Failed to fetch|Load failed/g, 'không kết nối được máy chủ');
    row.querySelector('small').textContent = err ? em : (res || '');
    row.querySelector('.ms').textContent = `${Math.round(performance.now() - t0)} ms`;
    row.classList.toggle('bad', !!err);
    if (err) bad.push(name); else ok++;
  }));
  const sum = document.getElementById('dgSum');
  if (sum) sum.innerHTML = bad.length
    ? `<b>${ok}/${checks.length} mục hoạt động.</b> Chưa được: ${bad.map(escapeHtml).join(', ')}.<br>Máy chủ miễn phí đôi khi quá tải – thử lại sau ít phút. Nếu “Dữ liệu đường” lỗi, app tự chuyển sang chỉ đường bằng máy chủ OSRM.`
    : `<b>Tất cả ${checks.length} mục đều hoạt động tốt.</b> VNav ${APP_VERSION} sẵn sàng.`;
}

document.addEventListener('touchstart', unlockAudio, { once: true, passive: true });
