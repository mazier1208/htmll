// Tìm kiếm địa điểm, địa chỉ ngược, tìm quanh đây theo danh mục

import { SOURCES, VN_SEARCH_BBOX } from './config.js';
import { fetchJSON, haversine } from './util.js';
import { overpass } from './overpass.js';
import { store } from './store.js';
import { PROVIDERS } from './providers.js';
import { formatNominatimAddress, formatPhotonAddress, formatOsmTags, extraInfoRows } from './address.js';
import { parseVnAddress, isAddressLike, provinceNames, houseNum } from './vnaddr.js';
import { normalizeVi } from './rank.js';

const CAT_VI = {
  restaurant: 'Nhà hàng', cafe: 'Quán cà phê', fuel: 'Cây xăng', hospital: 'Bệnh viện', clinic: 'Phòng khám',
  school: 'Trường học', university: 'Trường đại học', bank: 'Ngân hàng', atm: 'ATM', pharmacy: 'Nhà thuốc',
  hotel: 'Khách sạn', guest_house: 'Nhà nghỉ', supermarket: 'Siêu thị', marketplace: 'Chợ', parking: 'Bãi đỗ xe',
  police: 'Công an', place_of_worship: 'Nơi thờ tự', bus_station: 'Bến xe', station: 'Ga tàu', aerodrome: 'Sân bay',
  city: 'Thành phố', town: 'Thị xã/Thị trấn', village: 'Làng/Xã', suburb: 'Phường/Khu vực', residential: 'Đường',
  primary: 'Đường', secondary: 'Đường', tertiary: 'Đường', trunk: 'Quốc lộ', motorway: 'Cao tốc', house: 'Địa chỉ',
  attraction: 'Điểm du lịch', museum: 'Bảo tàng', park: 'Công viên', convenience: 'Cửa hàng tiện lợi', mall: 'Trung tâm thương mại',
  charging_station: 'Trạm sạc', fast_food: 'Đồ ăn nhanh', viewpoint: 'Điểm ngắm cảnh', toilets: 'Nhà vệ sinh',
  motorcycle_parking: 'Bãi gửi xe máy', car_repair: 'Sửa ô tô', motorcycle_repair: 'Sửa xe máy', island: 'Đảo', peak: 'Đỉnh núi'
};

function catLabel(key, value) {
  return CAT_VI[value] || CAT_VI[key] || '';
}

function provider() {
  const id = store.s.geocoder, key = (store.s.geoKey || '').trim();
  return id && id !== 'osm' && key && PROVIDERS[id] ? { api: PROVIDERS[id], key, id } : null;
}

// Nhận diện toạ độ "21.0285, 105.8542"
export function parseCoords(q) {
  const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(q);
  if (!m) return null;
  let a = +m[1], b = +m[2];
  if (Math.abs(a) > 90) [a, b] = [b, a];
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { name: `${a.toFixed(6)}, ${b.toFixed(6)}`, address: 'Toạ độ', lngLat: [b, a], type: 'coord' };
}

function photonToPlace(f) {
  const p = f.properties;
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const addr = formatPhotonAddress(p);
  return {
    name: p.name || street || addr.full.split(',')[0] || 'Địa điểm',
    address: addr.full,
    postcode: addr.postcode,
    category: catLabel(p.osm_key, p.osm_value),
    osmValue: p.osm_value, placeType: p.type,
    _ph: { housenumber: p.housenumber || '', street: p.street || '', type: p.type || '', name: p.name || '' },
    lngLat: f.geometry.coordinates,
    osm: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : undefined,
    extent: p.extent
  };
}

function nominatimToPlace(r) {
  const a = r.address || {};
  const name = r.namedetails?.['name:vi'] || r.name || [a.house_number, a.road].filter(Boolean).join(' ') || r.display_name.split(',')[0];
  const fa = formatNominatimAddress(a, name);
  return {
    name,
    address: fa.full,
    ...fa,
    fullAddress: fa.full,
    category: catLabel(r.category || r.class, r.type),
    osmValue: r.type, placeType: r.addresstype,
    importance: r.importance != null ? +r.importance : undefined,
    wiki: !!(r.extratags?.wikidata || r.extratags?.wikipedia),
    lngLat: [+r.lon, +r.lat],
    osm: r.osm_type ? `${r.osm_type[0].toUpperCase()}${r.osm_id}` : undefined,
    extratags: r.extratags
  };
}

async function photon(q, near, signal) {
  const params = new URLSearchParams({ q, limit: '10', bbox: VN_SEARCH_BBOX });
  if (near) {   // chỉ ưu tiên vị trí: lấy các nơi gần bạn
    params.set('lat', near[1]); params.set('lon', near[0]);
    params.set('zoom', '13'); params.set('location_bias_scale', '0.1');
  }
  const j = await fetchJSON(`${SOURCES.photon}?${params}`, { signal, timeout: 8000 });
  return j.features.map(photonToPlace);
}

// Hai lượt tìm song song: (1) quanh vị trí của bạn, (2) toàn quốc theo độ nổi tiếng.
// Gộp lại để bộ xếp hạng (rank.js) có đủ cả nơi gần lẫn nơi nổi tiếng.
async function osmSearch(q, near, signal) {
  const [a, b] = await Promise.allSettled([photon(q, near, signal), near ? photon(q, null, signal) : Promise.resolve([])]);
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  const results = [];
  const push = list => {
    for (const m of list) if (!results.some(r => (r.osm && r.osm === m.osm) || (haversine(r.lngLat, m.lngLat) < 50 && r.name === m.name))) results.push(m);
  };
  if (a.status === 'fulfilled') push(a.value);
  if (b.status === 'fulfilled') push(b.value);
  if (results.length < 3) {
    try {
      const p = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', namedetails: '1', extratags: '1', limit: '8', countrycodes: 'vn', 'accept-language': 'vi' });
      const j = await fetchJSON(`${SOURCES.nominatim}/search?${p}`, { signal, timeout: 10000 });
      const more = j.map(nominatimToPlace);
      for (const m of more) if (!results.some(r => haversine(r.lngLat, m.lngLat) < 50)) results.push(m);
    } catch (e) { if (e.name === 'AbortError') throw e; }
  }
  return results;
}

export async function searchPlaces(q, near, signal) {
  const c = parseCoords(q);
  if (c) return [c];
  let results = null;
  const pv = provider();
  if (pv) {
    try { results = await pv.api.autocomplete(q, near, pv.key, signal); }
    catch (e) { if (e.name === 'AbortError') throw e; console.warn(pv.id, e); results = null; }
  }
  if (!results || !results.length) {
    // Địa chỉ kiểu Việt Nam (số nhà, đường, xã/phường, tỉnh) → tìm riêng theo tỉnh, song song với tìm thường
    const [a, b] = await Promise.allSettled([osmSearch(q, near, signal), addressSearch(q, signal)]);
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const addr = b.status === 'fulfilled' ? b.value : [];
    const plain = a.status === 'fulfilled' ? a.value : [];
    results = [...addr];
    for (const m of plain) if (!results.some(r => (r.osm && r.osm === m.osm) || (haversine(r.lngLat, m.lngLat) < 30 && normalizeVi(r.name) === normalizeVi(m.name)))) results.push(m);
  }
  if (near) results.forEach(r => { if (r.lngLat) r.distance = haversine(near, r.lngLat); });
  return results;
}

// ------------------------------------------------------------------
//  Tìm địa chỉ Việt Nam theo tỉnh: số nhà → ước lượng theo số nhà lân cận → đường → xã/phường
// ------------------------------------------------------------------
const BBOX_KEY = 'vnav.provBBox.v1';
const bboxCache = (() => { try { return JSON.parse(localStorage.getItem(BBOX_KEY) || '{}'); } catch { return {}; } })();

async function photonRaw(params, signal) {
  const j = await fetchJSON(`${SOURCES.photon}?${new URLSearchParams(params)}`, { signal, timeout: 9000 });
  return j.features || [];
}
// Photon cũ không có tham số layer → thử lại không có layer
async function photonLayer(params, signal) {
  try { return await photonRaw(params, signal); }
  catch (e) { if (e.name === 'AbortError' || !params.layer) throw e; const { layer, ...rest } = params; return photonRaw(rest, signal); }
}

const strip = n => normalizeVi(n).replace(/^(tinh|thanh pho|tp)\s+/, '');
/** Khung bao của tỉnh (gồm cả các tỉnh cũ đã nhập vào), lấy từ ranh giới OSM rồi lưu lại */
export async function provinceBBox(name, signal) {
  if (bboxCache[name]) return bboxCache[name];
  let box = null;
  const names = provinceNames(name);
  const lists = await Promise.allSettled(names.map(n => photonRaw({ q: n, limit: '8', bbox: VN_SEARCH_BBOX, lang: 'default' }, signal)));
  lists.forEach((r, i) => {
    if (r.status !== 'fulfilled') return;
    const f = r.value.find(f => f.properties.extent && strip(f.properties.name) === strip(names[i])
      && (['state', 'city', 'county'].includes(f.properties.type) || ['province', 'state', 'administrative', 'city'].includes(f.properties.osm_value)));
    if (!f) return;
    const [w, n, e, so] = f.properties.extent;
    box = box ? [Math.min(box[0], w), Math.min(box[1], so), Math.max(box[2], e), Math.max(box[3], n)] : [w, so, e, n];
  });
  if (box) {
    box = [box[0] - 0.03, box[1] - 0.03, box[2] + 0.03, box[3] + 0.03].map(v => +v.toFixed(4));
    bboxCache[name] = box;
    try { localStorage.setItem(BBOX_KEY, JSON.stringify(bboxCache)); } catch { /* đầy bộ nhớ */ }
  }
  return box;
}

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const sameStreet = (p, street) => {
  const want = normalizeVi(street);
  const st = normalizeVi(p._ph?.street || (p._ph?.type === 'street' ? p.name : ''));
  return !!st && (st === want || st.endsWith(' ' + want) || want.endsWith(' ' + st));
};

export async function addressSearch(q, signal) {
  const a = parseVnAddress(q);
  if (!isAddressLike(a)) return [];
  const box = a.province ? await provinceBBox(a.province, signal).catch(e => { if (e.name === 'AbortError') throw e; return null; }) : null;
  const bbox = box ? box.join(',') : VN_SEARCH_BBOX;
  const inArea = p => !box || (p.lngLat[0] >= box[0] && p.lngLat[0] <= box[2] && p.lngLat[1] >= box[1] && p.lngLat[1] <= box[3]);
  const areaText = [a.hamlet, a.ward, a.district].filter(Boolean).map(normalizeVi);
  // điểm khớp xã/phường/huyện trong địa chỉ của kết quả
  const areaScore = p => { const t = normalizeVi([p.name, p.address].join(' ')); return areaText.filter(x => t.includes(x)).length; };
  const base = { bbox, lang: 'default' };
  // Tên phường/huyện KHÔNG đưa vào câu tìm: sau sáp nhập 2025 nhiều tên cũ không còn trong dữ liệu và làm hỏng
  // kết quả. Khung tỉnh đã giới hạn phạm vi; tên phường/huyện chỉ dùng để chọn đúng đường khi trùng tên (areaScore).
  const jobs = {};
  if (a.street) {
    jobs.exact = photonRaw({ ...base, q: [a.house, a.street].filter(Boolean).join(' '), limit: '10' }, signal);
    jobs.street = photonLayer({ ...base, q: a.street, layer: 'street', limit: '15' }, signal);
    if (a.house) jobs.houses = photonLayer({ ...base, q: a.street, layer: 'house', limit: '40' }, signal);
  }
  if (a.ward || a.district || a.hamlet) jobs.area = photonRaw({ ...base, q: [a.hamlet, a.ward || a.district].filter(Boolean).join(' '), limit: '8' }, signal);
  if (!a.street && a.rest.length) jobs.poi = photonRaw({ ...base, q: a.rest.join(' '), limit: '10' }, signal);
  const keys = Object.keys(jobs);
  const settled = await Promise.allSettled(keys.map(k => jobs[k]));
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  const got = {};
  keys.forEach((k, i) => { got[k] = settled[i].status === 'fulfilled' ? settled[i].value.map(photonToPlace).filter(inArea) : []; });

  const out = [];
  const add = (p, rank) => { if (!out.some(o => (o.osm && o.osm === p.osm && !o.approx && !p.approx) || (haversine(o.lngLat, p.lngLat) < 15 && normalizeVi(o.name) === normalizeVi(p.name)))) out.push({ ...p, addrRank: rank }); };
  const streetName = a.street;

  if (a.street) {
    const streets = (got.street || []).concat(got.exact || []).filter(p => sameStreet(p, a.street) && p._ph.type === 'street')
      .sort((x, y) => areaScore(y) - areaScore(x));
    const best = streets[0];
    if (a.house) {
      const wantN = String(a.house).toLowerCase();
      const exact = [...(got.exact || []), ...(got.houses || [])].filter(p => p._ph.housenumber.toLowerCase() === wantN && sameStreet(p, a.street))
        .sort((x, y) => areaScore(y) - areaScore(x));
      exact.forEach(p => add(p, 0));
      if (!exact.length) {
        // Ước lượng theo số nhà lân cận trên cùng con đường (số chẵn/lẻ cùng một bên)
        const n = houseNum(a.house);
        let nb = [...(got.houses || []), ...(got.exact || [])].filter(p => houseNum(p._ph.housenumber) != null && sameStreet(p, a.street));
        if (best) nb = nb.filter(p => haversine(p.lngLat, best.lngLat) < 4000);
        else if (areaText.length) { const top = Math.max(0, ...nb.map(areaScore)); nb = nb.filter(p => areaScore(p) === top); }
        const side = nb.filter(p => houseNum(p._ph.housenumber) % 2 === n % 2);
        const pool = side.length >= 2 ? side : nb;
        const lower = pool.filter(p => houseNum(p._ph.housenumber) < n).sort((x, y) => houseNum(y._ph.housenumber) - houseNum(x._ph.housenumber))[0];
        const upper = pool.filter(p => houseNum(p._ph.housenumber) > n).sort((x, y) => houseNum(x._ph.housenumber) - houseNum(y._ph.housenumber))[0];
        const ref = upper || lower || best;
        const name = [a.house, a.alley, streetName].filter(Boolean).join(' ');
        // địa chỉ của khu vực (bỏ "47 Lý Thái Tổ" của nhà lân cận)
        const areaAddr = from => {
          const parts = (from.address || '').split(', ');
          if (from._ph?.housenumber && parts[0] && normalizeVi(parts[0]).startsWith(normalizeVi(from._ph.housenumber))) parts.shift();
          if (from._ph?.type === 'street' && normalizeVi(parts[0]) === normalizeVi(from.name)) parts.shift();
          return parts.join(', ');
        };
        const mk = (lngLat, note, kind, from) => ({
          name, address: areaAddr(from), category: '', lngLat, approx: kind, approxNote: note,
          ward: from.ward, city: from.city
        });
        if (lower && upper && haversine(lower.lngLat, upper.lngLat) < 1500 && houseNum(upper._ph.housenumber) - houseNum(lower._ph.housenumber) <= 300) {
          const l = houseNum(lower._ph.housenumber), u = houseNum(upper._ph.housenumber);
          add(mk(lerp(lower.lngLat, upper.lngLat, (n - l) / (u - l)), `Vị trí ước lượng giữa số ${lower._ph.housenumber} và số ${upper._ph.housenumber} – số ${a.house} chưa có trên bản đồ.`, 'house', upper), 1);
        } else if (ref && ref !== best && Math.abs(houseNum(ref._ph.housenumber) - n) <= 30) {
          add(mk(ref.lngLat, `Vị trí gần số ${ref._ph.housenumber} – số ${a.house} chưa có trên bản đồ.`, 'house', ref), 1);
        } else if (best) {
          add(mk(best.lngLat, `Số ${a.house} chưa có trên bản đồ – đang ghim trên đường ${best.name}. Hãy xem lại vị trí khi đến gần.`, 'street', best), 2);
        }
      }
    }
    streets.forEach(p => add(p, 3));
  }
  // Thôn / xã / phường / huyện
  const areas = (got.area || []).filter(p => areaScore(p) > 0 && (['district', 'locality', 'city', 'county', 'other'].includes(p._ph.type) || ['village', 'hamlet', 'suburb', 'quarter', 'neighbourhood', 'town', 'administrative'].includes(p.osmValue)))
    .sort((x, y) => areaScore(y) - areaScore(x));
  if ((a.street || a.house) && !out.length && areas[0]) {
    const ar = areas[0];
    add({ ...ar, name: [a.house, a.alley, a.street].filter(Boolean).join(' ') || ar.name, approx: 'area',
      approxNote: `Chưa tìm thấy ${a.street ? 'đường ' + a.street : 'địa chỉ này'} trên bản đồ – đang ghim ở ${ar.name}.` }, 4);
  }
  areas.forEach(p => add(p, 5));
  (got.poi || []).forEach(p => add(p, 6));

  // Không có gì: thử Nominatim, giới hạn trong tỉnh
  if (!out.length) {
    try {
      const p = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', namedetails: '1', limit: '5', countrycodes: 'vn', 'accept-language': 'vi' });
      if (box) { p.set('viewbox', box.join(',')); p.set('bounded', '1'); }
      const j = await fetchJSON(`${SOURCES.nominatim}/search?${p}`, { signal, timeout: 10000 });
      j.map(nominatimToPlace).forEach(x => add(x, 6));
    } catch (e) { if (e.name === 'AbortError') throw e; }
  }
  return out.map(p => ({ ...p, addrMatch: true }));
}

// Lấy toạ độ cho kết quả của Vietmap/Goong (kết quả gợi ý chưa có toạ độ)
export async function resolvePlace(p) {
  if (p.lngLat || !p.ref) return p;
  const api = PROVIDERS[p.ref.provider];
  const d = await api.details(p.ref.id, store.s.geoKey.trim());
  return { ...p, ...d, name: p.name || d.name, category: p.category };
}

export async function reverseGeocode(lngLat) {
  const pv = provider();
  if (pv) {
    try { return await pv.api.reverse(lngLat, pv.key); } catch (e) { console.warn(pv.id, e); }
  }
  const p = new URLSearchParams({ lat: lngLat[1], lon: lngLat[0], format: 'jsonv2', zoom: '18', addressdetails: '1', namedetails: '1', 'accept-language': 'vi', extratags: '1' });
  try {
    const r = await fetchJSON(`${SOURCES.nominatim}/reverse?${p}`, { timeout: 9000 });
    if (r.error) throw new Error(r.error);
    const place = nominatimToPlace(r);
    place.lngLat = lngLat;
    return place;
  } catch {
    return { name: 'Vị trí đã ghim', address: `${lngLat[1].toFixed(6)}, ${lngLat[0].toFixed(6)}`, lngLat, type: 'coord' };
  }
}

// ------------------------------------------------------------------
//  Bổ sung chi tiết địa điểm: địa chỉ đầy đủ, liên hệ, giờ mở cửa, ảnh, Wikipedia
// ------------------------------------------------------------------
async function nominatimLookup(osm) {
  const p = new URLSearchParams({ osm_ids: osm, format: 'jsonv2', addressdetails: '1', extratags: '1', namedetails: '1', 'accept-language': 'vi' });
  const j = await fetchJSON(`${SOURCES.nominatim}/lookup?${p}`, { timeout: 9000 });
  return j[0];
}

async function wikiSummary(lang, title) {
  const j = await fetchJSON(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, { timeout: 8000 });
  return {
    title: j.title, extract: j.extract, url: j.content_urls?.mobile?.page || j.content_urls?.desktop?.page,
    photo: j.originalimage?.source || j.thumbnail?.source, lang
  };
}

async function wikidataInfo(qid) {
  const j = await fetchJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks|claims&sitefilter=viwiki|enwiki&format=json&origin=*`, { timeout: 8000 });
  const e = j.entities?.[qid];
  if (!e) return {};
  const img = e.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  const site = e.sitelinks?.viwiki ? ['vi', e.sitelinks.viwiki.title] : e.sitelinks?.enwiki ? ['en', e.sitelinks.enwiki.title] : null;
  return { image: img, site };
}

const commonsUrl = file => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/^File:/i, ''))}?width=800`;

export async function enrichPlace(p) {
  const out = {};
  let tags = p.extratags || null;

  // 1) Thông tin OSM đầy đủ
  try {
    const r = p.osm ? await nominatimLookup(p.osm) : null;
    if (r) {
      const n = nominatimToPlace(r);
      Object.assign(out, { fullAddress: n.address, houseNumber: n.houseNumber, street: n.street, ward: n.ward, district: n.district, city: n.city, postcode: n.postcode });
      tags = { ...(r.extratags || {}), ...(tags || {}) };
      if (!p.category && n.category) out.category = n.category;
    }
  } catch { /* bỏ qua */ }

  // 2) Địa chỉ chính xác hơn từ nguồn thương mại (nếu có key) hoặc địa chỉ ngược OSM
  if (!p.fullAddress && (provider() || !out.fullAddress)) {
    try {
      const r = await reverseGeocode(p.lngLat);
      if (r.type !== 'coord') {
        const addr = r.fullAddress || r.address;
        if (provider() || !out.fullAddress) out.fullAddress = addr;
        if (r.source) out.addressSource = r.source;
        for (const k of ['ward', 'district', 'city', 'postcode']) if (!out[k] && r[k]) out[k] = r[k];
        if (!tags && r.extratags && p.type !== 'coord') tags = r.extratags;
      }
    } catch { /* bỏ qua */ }
  }

  // 3) Liên hệ, giờ mở cửa, tiện ích
  if (tags) {
    const t = tags;
    out.phone = p.phone || t.phone || t['contact:phone'] || t['contact:mobile'];
    out.website = p.website || t.website || t['contact:website'] || t.url;
    out.email = t.email || t['contact:email'];
    out.facebook = t['contact:facebook'] || t.facebook;
    out.hours = p.hours || t.opening_hours;
    out.extraRows = extraInfoRows(t);
    out.wikidata = t.wikidata;
    out.wikipedia = t.wikipedia;
    if (t.image && /^https?:/.test(t.image)) out.photo = t.image;
    else if (t.wikimedia_commons && /^File:/i.test(t.wikimedia_commons)) out.photo = commonsUrl(t.wikimedia_commons);
    if (!out.fullAddress) { const a = formatOsmTags(t); if (a) out.fullAddress = a; }
  }

  // 4) Wikipedia / Wikidata: mô tả + ảnh
  try {
    let site = null;
    if (out.wikipedia) { const m = /^([a-z-]+):(.+)$/.exec(out.wikipedia); if (m) site = [m[1], m[2]]; }
    if (out.wikidata) {
      const wd = await wikidataInfo(out.wikidata);
      if (!out.photo && wd.image) out.photo = commonsUrl(wd.image);
      if (wd.site && (!site || site[0] !== 'vi')) site = wd.site;
    }
    if (site) {
      const w = await wikiSummary(site[0], site[1]);
      out.wiki = w;
      if (!out.photo && w.photo) out.photo = w.photo;
    }
  } catch { /* bỏ qua */ }

  return out;
}

// Tìm quanh đây theo danh mục (Overpass)
// ------------------------------------------------------------------
//  Tìm quanh đây theo danh mục (cây xăng, trạm sạc, nhà hàng…)
//  Hai nguồn chạy song song, kết quả về đến đâu dùng đến đó:
//   • Nominatim  – nhanh, ổn định, tối đa 50 kết quả mỗi loại
//   • Overpass   – đầy đủ nhất nhưng hay quá tải
// ------------------------------------------------------------------

/** '["amenity"~"^(restaurant|fast_food)$"]' → { key: 'amenity', values: ['restaurant', 'fast_food'] } */
export function catTags(cat) {
  const m = /\["([\w:]+)"(=|~)"\^?\(?([^"$)]+)\)?\$?"\]/.exec(cat.q);
  return m ? { key: m[1], values: m[3].split('|') } : { key: '', values: [] };
}

function bboxAround(center, radius) {
  const dLat = radius / 111320, dLng = radius / (111320 * Math.cos(center[1] * Math.PI / 180));
  return [center[0] - dLng, center[1] - dLat, center[0] + dLng, center[1] + dLat];
}

function overpassToPlace(e, cat, center) {
  const t = e.tags || {};
  const lngLat = e.type === 'node' ? [e.lon, e.lat] : [e.center.lon, e.center.lat];
  return {
    name: t['name:vi'] || t.name || t.brand || t.operator || cat.label,
    address: formatOsmTags(t),
    category: catLabel('', Object.values(t).find(v => CAT_VI[v])) || cat.label,
    lngLat,
    distance: haversine(center, lngLat),
    phone: t.phone || t['contact:phone'],
    website: t.website || t['contact:website'],
    hours: t.opening_hours,
    brand: t.brand,
    extratags: t,
    osm: `${e.type[0].toUpperCase()}${e.id}`
  };
}

export async function nearbyOverpass(cat, center, radius, signal) {
  const q = `[out:json][timeout:20];(nwr${cat.q}(around:${radius},${center[1]},${center[0]}););out center tags 120;`;
  const j = await overpass(q, signal, 15000);
  return j.elements.map(e => overpassToPlace(e, cat, center)).sort((a, b) => a.distance - b.distance);
}

// Nominatim cho phép tìm theo thẻ: q=[amenity=fuel] trong một khung (bounded). Tối đa 2 loại / lần, cách nhau 1 giây.
let lastNominatim = 0;
export async function nearbyNominatim(cat, center, radius, signal) {
  const { key, values } = catTags(cat);
  if (!key) return [];
  const [w, s, e, n] = bboxAround(center, radius);
  const out = [];
  for (const v of values.slice(0, 2)) {
    const wait = lastNominatim + 1100 - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
    lastNominatim = Date.now();
    const p = new URLSearchParams({ q: `[${key}=${v}]`, format: 'jsonv2', addressdetails: '1', extratags: '1', namedetails: '1',
      limit: '50', countrycodes: 'vn', 'accept-language': 'vi', viewbox: `${w},${n},${e},${s}`, bounded: '1' });
    const j = await fetchJSON(`${SOURCES.nominatim}/search?${p}`, { signal, timeout: 12000 });
    for (const r of j) {
      const pl = nominatimToPlace(r);
      const t = r.extratags || {};
      if (!r.name && !r.namedetails?.name) pl.name = t.brand || t.operator || cat.label;
      pl.category = pl.category || cat.label;
      pl.distance = haversine(center, pl.lngLat);
      if (pl.distance <= radius * 1.05) out.push(Object.assign(pl, { phone: t.phone || t['contact:phone'], website: t.website || t['contact:website'], hours: t.opening_hours, brand: t.brand }));
    }
  }
  return out;
}

/** Gộp, bỏ trùng (cùng mã OSM, hoặc cùng tên trong 40 m), sắp theo khoảng cách */
export function mergeNearby(...lists) {
  const out = [];
  for (const list of lists) for (const p of list || []) {
    const i = out.findIndex(o => (o.osm && p.osm && o.osm === p.osm) || (haversine(o.lngLat, p.lngLat) < 40 && normalizeVi(o.name) === normalizeVi(p.name)));
    if (i < 0) out.push(p);
    else if (!out[i].osm && p.osm) out[i] = { ...out[i], ...p };   // ưu tiên bản có đủ thông tin (từ máy chủ)
  }
  return out.sort((a, b) => a.distance - b.distance);
}

// Giữ cho mã cũ: tìm một lần, cả hai nguồn
export async function searchNearby(cat, center, radius = 3000) {
  const [a, b] = await Promise.allSettled([nearbyOverpass(cat, center, radius), nearbyNominatim(cat, center, radius)]);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  return mergeNearby(a.value, b.value);
}
