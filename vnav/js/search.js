// Tìm kiếm địa điểm, địa chỉ ngược, tìm quanh đây theo danh mục

import { SOURCES, VN_SEARCH_BBOX } from './config.js';
import { fetchJSON, haversine } from './util.js';
import { overpass } from './overpass.js';
import { store } from './store.js';
import { PROVIDERS } from './providers.js';
import { formatNominatimAddress, formatPhotonAddress, formatOsmTags, extraInfoRows } from './address.js';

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
  if (!results || !results.length) results = await osmSearch(q, near, signal);
  if (near) results.forEach(r => { if (r.lngLat) r.distance = haversine(near, r.lngLat); });
  return results;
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
export async function searchNearby(cat, center, radius = 3000) {
  const q = `[out:json][timeout:20];(nwr${cat.q}(around:${radius},${center[1]},${center[0]}););out center tags 80;`;
  const j = await overpass(q);
  return j.elements.map(e => {
    const t = e.tags || {};
    const lngLat = e.type === 'node' ? [e.lon, e.lat] : [e.center.lon, e.center.lat];
    return {
      name: t['name:vi'] || t.name || t.brand || t.operator || cat.label,
      address: formatOsmTags(t),
      category: cat.label,
      lngLat,
      distance: haversine(center, lngLat),
      phone: t.phone || t['contact:phone'],
      website: t.website || t['contact:website'],
      hours: t.opening_hours,
      brand: t.brand,
      extratags: t,
      osm: `${e.type[0].toUpperCase()}${e.id}`
    };
  }).sort((a, b) => a.distance - b.distance);
}
