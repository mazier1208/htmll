// Nguồn địa chỉ thương mại tại Việt Nam (tuỳ chọn, cần API key của bạn):
//  • Vietmap  – https://maps.vietmap.vn  (search/autocomplete/place/reverse v3)
//  • Goong    – https://rsapi.goong.io   (Place/AutoComplete, Place/Detail, Geocode)
// Định dạng tham số và kết quả theo SDK chính thức: @vietmap/vietmap-api 1.1.2, @goongmaps/goong-sdk 1.0.7.
// Có số nhà, ngõ/hẻm, phường/xã… chi tiết hơn dữ liệu mở; lỗi thì ứng dụng tự quay về OpenStreetMap.

import { fetchJSON } from './util.js';

const VM = 'https://maps.vietmap.vn/api';
const GOONG = 'https://rsapi.goong.io';

function vietmapBoundaries(b = []) {
  // type: 0 = tỉnh/thành, 1 = quận/huyện, 2 = phường/xã
  const by = t => b.find(x => x.type === t)?.full_name || '';
  return { city: by(0), district: by(1), ward: by(2) };
}

export const vietmap = {
  label: 'Vietmap',
  async autocomplete(q, near, key, signal) {
    const p = new URLSearchParams({ apikey: key, text: q });
    if (near) p.set('focus', `${near[1]},${near[0]}`);
    const arr = await fetchJSON(`${VM}/autocomplete/v3?${p}`, { signal, timeout: 8000 });
    return (Array.isArray(arr) ? arr : []).map(r => ({
      name: r.name || r.display,
      address: r.address || r.display,
      category: '',
      lngLat: null,
      ref: { provider: 'vietmap', id: r.ref_id },
      ...vietmapBoundaries(r.boundaries)
    }));
  },
  async details(id, key) {
    const p = new URLSearchParams({ apikey: key, refid: id, refId: id });
    const r = await fetchJSON(`${VM}/place/v3?${p}`, { timeout: 8000 });
    if (r == null || r.lat == null) throw new Error('Vietmap: không có toạ độ');
    return {
      name: r.name || r.display,
      address: r.address || r.display,
      fullAddress: r.display,
      lngLat: [r.lng, r.lat],
      houseNumber: r.hs_num || '', street: r.street || '', ward: r.ward || '', district: r.district || '', city: r.city || '',
      source: 'Vietmap'
    };
  },
  async reverse(lngLat, key) {
    const p = new URLSearchParams({ apikey: key, lat: lngLat[1], lng: lngLat[0] });
    const arr = await fetchJSON(`${VM}/reverse/v3?${p}`, { timeout: 8000 });
    const r = Array.isArray(arr) ? arr[0] : arr;
    if (!r) throw new Error('Vietmap: không có kết quả');
    return {
      name: r.name || r.display,
      address: r.address || r.display,
      fullAddress: r.display,
      lngLat,
      ref: r.ref_id ? { provider: 'vietmap', id: r.ref_id } : undefined,
      ...vietmapBoundaries(r.boundaries),
      source: 'Vietmap'
    };
  }
};

function goongCompound(c = {}) {
  return { ward: c.commune || '', district: c.district || '', city: c.province || '' };
}

export const goong = {
  label: 'Goong',
  async autocomplete(q, near, key, signal) {
    const p = new URLSearchParams({ api_key: key, input: q, limit: '10', more_compound: 'true' });
    if (near) { p.set('location', `${near[1]},${near[0]}`); p.set('radius', '100'); }
    const j = await fetchJSON(`${GOONG}/Place/AutoComplete?${p}`, { signal, timeout: 8000 });
    return (j.predictions || []).map(r => ({
      name: r.structured_formatting?.main_text || r.description,
      address: r.structured_formatting?.secondary_text || r.description,
      category: '',
      lngLat: null,
      ref: { provider: 'goong', id: r.place_id },
      ...goongCompound(r.compound)
    }));
  },
  async details(id, key) {
    const p = new URLSearchParams({ api_key: key, place_id: id });
    const j = await fetchJSON(`${GOONG}/Place/Detail?${p}`, { timeout: 8000 });
    const r = j.result;
    if (!r?.geometry?.location) throw new Error('Goong: không có toạ độ');
    return {
      name: r.name || r.formatted_address,
      address: r.formatted_address,
      fullAddress: r.formatted_address,
      lngLat: [r.geometry.location.lng, r.geometry.location.lat],
      ...goongCompound(r.compound),
      source: 'Goong'
    };
  },
  async reverse(lngLat, key) {
    const p = new URLSearchParams({ api_key: key, latlng: `${lngLat[1]},${lngLat[0]}` });
    const j = await fetchJSON(`${GOONG}/Geocode?${p}`, { timeout: 8000 });
    const r = j.results?.[0];
    if (!r) throw new Error('Goong: không có kết quả');
    return {
      name: r.name || r.formatted_address.split(',')[0],
      address: r.formatted_address,
      fullAddress: r.formatted_address,
      lngLat,
      ref: r.place_id ? { provider: 'goong', id: r.place_id } : undefined,
      ...goongCompound(r.compound),
      source: 'Goong'
    };
  }
};

export const PROVIDERS = { vietmap, goong };
