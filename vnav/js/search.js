// Tìm kiếm địa điểm, địa chỉ ngược, tìm quanh đây theo danh mục

import { SOURCES, VN_SEARCH_BBOX } from './config.js';
import { fetchJSON, haversine } from './util.js';
import { overpass } from './overpass.js';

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
  const parts = [street !== p.name ? street : '', p.locality, p.district, p.city, p.county, p.state].filter(Boolean);
  const uniq = [...new Set(parts)].filter(x => x !== p.name);
  return {
    name: p.name || street || uniq[0] || 'Địa điểm',
    address: uniq.join(', '),
    category: catLabel(p.osm_key, p.osm_value),
    lngLat: f.geometry.coordinates,
    osm: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : undefined,
    extent: p.extent
  };
}

function nominatimToPlace(r) {
  const a = r.address || {};
  const name = r.name || [a.house_number, a.road].filter(Boolean).join(' ') || r.display_name.split(',')[0];
  return {
    name,
    address: r.display_name.split(',').slice(1).map(s => s.trim()).filter(s => s && s !== 'Việt Nam' && !/^\d{5,6}$/.test(s)).join(', '),
    category: catLabel(r.class, r.type),
    lngLat: [+r.lon, +r.lat],
    osm: r.osm_type ? `${r.osm_type[0].toUpperCase()}${r.osm_id}` : undefined,
    extratags: r.extratags
  };
}

export async function searchPlaces(q, near, signal) {
  const c = parseCoords(q);
  if (c) return [c];
  const params = new URLSearchParams({ q, limit: '10', bbox: VN_SEARCH_BBOX });
  if (near) { params.set('lat', near[1]); params.set('lon', near[0]); params.set('location_bias_scale', '0.3'); }
  let results = [];
  try {
    const j = await fetchJSON(`${SOURCES.photon}?${params}`, { signal, timeout: 8000 });
    results = j.features.map(photonToPlace);
  } catch (e) {
    if (e.name === 'AbortError') throw e;
  }
  if (results.length < 3) {
    try {
      const p = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', limit: '8', countrycodes: 'vn', 'accept-language': 'vi' });
      const j = await fetchJSON(`${SOURCES.nominatim}/search?${p}`, { signal, timeout: 10000 });
      const more = j.map(nominatimToPlace);
      for (const m of more) if (!results.some(r => haversine(r.lngLat, m.lngLat) < 50)) results.push(m);
    } catch (e) { if (e.name === 'AbortError') throw e; }
  }
  if (near) results.forEach(r => { r.distance = haversine(near, r.lngLat); });
  return results;
}

export async function reverseGeocode(lngLat) {
  const p = new URLSearchParams({ lat: lngLat[1], lon: lngLat[0], format: 'jsonv2', zoom: '18', addressdetails: '1', 'accept-language': 'vi', extratags: '1' });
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

// Tìm quanh đây theo danh mục (Overpass)
export async function searchNearby(cat, center, radius = 3000) {
  const q = `[out:json][timeout:20];(nwr${cat.q}(around:${radius},${center[1]},${center[0]}););out center tags 80;`;
  const j = await overpass(q);
  return j.elements.map(e => {
    const t = e.tags || {};
    const lngLat = e.type === 'node' ? [e.lon, e.lat] : [e.center.lon, e.center.lat];
    const addr = [t['addr:housenumber'], t['addr:street'], t['addr:subdistrict'] || t['addr:ward'], t['addr:district'], t['addr:city']].filter(Boolean).join(', ');
    return {
      name: t['name:vi'] || t.name || t.brand || t.operator || cat.label,
      address: addr,
      category: cat.label,
      lngLat,
      distance: haversine(center, lngLat),
      phone: t.phone || t['contact:phone'],
      website: t.website || t['contact:website'],
      hours: t.opening_hours,
      brand: t.brand,
      osm: `${e.type[0].toUpperCase()}${e.id}`
    };
  }).sort((a, b) => a.distance - b.distance);
}
