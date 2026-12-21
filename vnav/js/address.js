// Chuẩn hoá địa chỉ kiểu Việt Nam, giờ mở cửa, Plus Code và thông tin bổ sung của địa điểm.

import { findProvince } from './vnaddr.js';

// Tỉnh cũ đã sáp nhập (01/07/2025): "Bắc Giang" → "Bắc Giang (nay thuộc Bắc Ninh)"
export function provinceLabel(state) {
  const p = state && findProvince(state);
  return p?.old ? `${state} (nay thuộc ${p.name})` : state;
}

const uniq = arr => {
  const out = [];
  for (const x of arr) {
    const v = (x || '').trim();
    if (v && !out.some(o => o.toLowerCase() === v.toLowerCase())) out.push(v);
  }
  return out;
};

// Địa chỉ từ Nominatim (addressdetails=1) → "Số nhà Đường, Phường/Xã, Quận/Huyện, Tỉnh/Thành phố"
export function formatNominatimAddress(a = {}, name = '') {
  const street = a.road || a.pedestrian || a.footway || a.path || a.cycleway || a.square || '';
  const line1 = [a.house_number, street].filter(Boolean).join(' ');
  const cityName = a.city || (a.state ? '' : a.town) || '';
  // Lấy mọi cấp hành chính có trong dữ liệu (OSM Việt Nam ghi phường/quận ở nhiều trường khác nhau,
  // và sau sắp xếp đơn vị hành chính 2025 có nơi chỉ còn phường/xã + tỉnh/thành)
  const levels = [a.hamlet, a.neighbourhood, a.allotments, a.quarter, a.suburb, a.village,
    a.city && a.town ? a.town : '', a.city_district, a.county, a.district, a.municipality, cityName, provinceLabel(a.state), provinceLabel(a.province)];
  const parts = uniq([line1, ...levels]).filter(p => p !== name);
  return {
    full: parts.join(', '),
    houseNumber: a.house_number || '', street,
    ward: a.quarter || a.suburb || a.village || '',
    district: a.city_district || a.county || a.district || '',
    city: a.state || a.province || cityName,
    postcode: a.postcode || ''
  };
}

// Địa chỉ từ Photon
export function formatPhotonAddress(p) {
  const line1 = [p.housenumber, p.street].filter(Boolean).join(' ');
  const parts = uniq([line1, p.locality, p.district, p.city, p.county, provinceLabel(p.state)]).filter(x => x !== p.name);
  return { full: parts.join(', '), postcode: p.postcode || '' };
}

// Địa chỉ từ thẻ addr:* của OSM
export function formatOsmTags(t = {}) {
  const line1 = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const parts = uniq([line1, t['addr:hamlet'], t['addr:subdistrict'] || t['addr:ward'] || t['addr:quarter'] || t['addr:suburb'],
    t['addr:district'], t['addr:city'], t['addr:province'] || t['addr:state']]);
  return parts.join(', ');
}

// ---------------------------------------------------------------
//  Giờ mở cửa (opening_hours của OSM) → tiếng Việt + trạng thái
// ---------------------------------------------------------------
const OSM_DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
export const VI_DAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
const toMin = s => { const [h, m] = s.split(':').map(Number); return h * 60 + (m || 0); };
const fmtMin = m => { m = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

// Trả về mảng 7 ngày (Thứ Hai..Chủ Nhật), mỗi ngày là danh sách [mở, đóng] theo phút; null nếu không hiểu được
export function parseOpeningHours(str) {
  if (!str) return null;
  const s = str.trim();
  if (s === '24/7') return Array.from({ length: 7 }, () => [[0, 1440]]);
  const week = Array.from({ length: 7 }, () => null);
  let any = false;
  for (let rule of s.split(';')) {
    rule = rule.trim();
    if (!rule) continue;
    if (/^PH\b/.test(rule)) continue; // ngày lễ: bỏ qua
    const m = /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?)+)?\s*(?:,\s*PH)?\s*(.*)$/.exec(rule);
    if (!m) return null;
    let days = [0, 1, 2, 3, 4, 5, 6];
    if (m[1]) {
      days = [];
      for (const part of m[1].split(',').filter(Boolean)) {
        const [a, b] = part.split('-');
        const ia = OSM_DAYS.indexOf(a), ib = b ? OSM_DAYS.indexOf(b) : ia;
        if (ia < 0 || ib < 0) return null;
        for (let i = ia; ; i = (i + 1) % 7) { days.push(i); if (i === ib) break; }
      }
    }
    const times = m[2].trim();
    let ranges;
    if (/^(off|closed)$/i.test(times)) ranges = [];
    else if (!times || times === '24/7') ranges = [[0, 1440]];
    else {
      ranges = [];
      for (const tr of times.split(',')) {
        const tm = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\+?$/.exec(tr.trim());
        if (!tm) return null;
        let a = toMin(tm[1]), b = toMin(tm[2]);
        if (b <= a) b += 1440; // qua nửa đêm
        ranges.push([a, b]);
      }
    }
    for (const d of days) week[d] = ranges;
    any = true;
  }
  return any ? week : null;
}

export function openingStatus(week, now = new Date()) {
  if (!week) return null;
  const d = (now.getDay() + 6) % 7; // 0 = Thứ Hai
  const t = now.getHours() * 60 + now.getMinutes();
  const today = week[d] || [];
  const prev = week[(d + 6) % 7] || [];
  for (const [a, b] of today) if (t >= a && t < b) return { open: true, text: b >= 1440 && a === 0 && today.length === 1 && b === 1440 ? 'Mở cửa cả ngày' : `Đóng cửa lúc ${fmtMin(b)}` };
  for (const [, b] of prev) if (b > 1440 && t + 1440 < b) return { open: true, text: `Đóng cửa lúc ${fmtMin(b)}` };
  const later = today.filter(([a]) => a > t).sort((x, y) => x[0] - y[0])[0];
  if (later) return { open: false, text: `Mở cửa lúc ${fmtMin(later[0])}` };
  for (let k = 1; k <= 7; k++) {
    const dd = (d + k) % 7, r = (week[dd] || [])[0];
    if (r) return { open: false, text: `Mở cửa ${fmtMin(r[0])} ${k === 1 ? 'ngày mai' : VI_DAYS[dd]}` };
  }
  return { open: false, text: 'Đóng cửa' };
}

export function weekTable(week) {
  return week.map((r, i) => ({
    day: VI_DAYS[i],
    text: r == null ? '—' : !r.length ? 'Đóng cửa' : r.length === 1 && r[0][0] === 0 && r[0][1] === 1440 ? 'Mở cửa 24 giờ' : r.map(([a, b]) => `${fmtMin(a)}–${fmtMin(b)}`).join(', ')
  }));
}

// ---------------------------------------------------------------
//  Plus Code (Open Location Code) – mã vị trí mở, dùng được trên Google Maps
// ---------------------------------------------------------------
const OLC = '23456789CFGHJMPQRVWX';
export function plusCode(lat, lng) {
  lat = Math.min(89.9999999, Math.max(-90, lat));
  lng = ((lng + 180) % 360 + 360) % 360 - 180;
  let la = Math.floor((lat + 90) * 8000), lo = Math.floor((lng + 180) * 8000);
  const dl = [], dn = [];
  for (let i = 0; i < 5; i++) { dl.unshift(la % 20); la = Math.floor(la / 20); dn.unshift(lo % 20); lo = Math.floor(lo / 20); }
  let code = '';
  for (let i = 0; i < 5; i++) { code += OLC[dl[i]] + OLC[dn[i]]; if (i === 3) code += '+'; }
  return code; // ví dụ 7PH7V4QM+6V
}
export function shortPlusCode(code) { return code.slice(4); }

// ---------------------------------------------------------------
//  Nhãn tiếng Việt cho các thẻ OSM thường gặp
// ---------------------------------------------------------------
const CUISINE = { vietnamese: 'Món Việt', pho: 'Phở', noodle: 'Bún/Mì', coffee_shop: 'Cà phê', seafood: 'Hải sản', chinese: 'Món Hoa', japanese: 'Món Nhật', korean: 'Món Hàn', thai: 'Món Thái', pizza: 'Pizza', burger: 'Burger', chicken: 'Gà', bbq: 'Nướng', hotpot: 'Lẩu', vegetarian: 'Chay', vegan: 'Thuần chay', italian: 'Món Ý', french: 'Món Pháp', indian: 'Món Ấn', international: 'Quốc tế', sandwich: 'Bánh mì', bubble_tea: 'Trà sữa', ice_cream: 'Kem', tea: 'Trà', cake: 'Bánh ngọt', sushi: 'Sushi', steak_house: 'Bít tết', regional: 'Đặc sản địa phương' };
export function cuisineVi(v) {
  return v.split(';').map(x => CUISINE[x.trim()] || x.trim().replace(/_/g, ' ')).join(', ');
}

export function extraInfoRows(t = {}) {
  const rows = [];
  const yes = v => v === 'yes' || v === 'designated';
  if (t.cuisine) rows.push(['🍽️', 'Ẩm thực: ' + cuisineVi(t.cuisine)]);
  if (t.brand) rows.push(['🏷️', 'Thương hiệu: ' + t.brand]);
  if (t.operator && t.operator !== t.brand) rows.push(['🏢', 'Đơn vị quản lý: ' + t.operator]);
  if (t.stars) rows.push(['⭐', `Khách sạn ${t.stars} sao`]);
  if (t.rooms) rows.push(['🛏️', `${t.rooms} phòng`]);
  if (t.beds) rows.push(['🛏️', `${t.beds} giường bệnh`]);
  if (t.capacity) rows.push(['🚗', `Sức chứa: ${t.capacity}`]);
  if (t.fee) rows.push(['💵', yes(t.fee) ? 'Có thu phí' : t.fee === 'no' ? 'Miễn phí' : 'Phí: ' + t.fee]);
  if (t.internet_access) rows.push(['📶', t.internet_access === 'no' ? 'Không có Wi‑Fi' : 'Có Wi‑Fi' + (t['internet_access:fee'] === 'no' ? ' miễn phí' : '')]);
  if (t.wheelchair) rows.push(['♿', yes(t.wheelchair) ? 'Lối đi cho xe lăn' : t.wheelchair === 'limited' ? 'Lối đi xe lăn hạn chế' : 'Không có lối đi cho xe lăn']);
  if (t.air_conditioning && yes(t.air_conditioning)) rows.push(['❄️', 'Có điều hoà']);
  if (t.outdoor_seating && yes(t.outdoor_seating)) rows.push(['🪑', 'Có chỗ ngồi ngoài trời']);
  if (t.takeaway && yes(t.takeaway)) rows.push(['🥡', 'Có mua mang đi']);
  if (t.delivery && yes(t.delivery)) rows.push(['🛵', 'Có giao hàng']);
  const pay = Object.keys(t).filter(k => k.startsWith('payment:') && yes(t[k])).map(k => ({ cash: 'Tiền mặt', cards: 'Thẻ', credit_cards: 'Thẻ tín dụng', debit_cards: 'Thẻ ghi nợ', visa: 'Visa', mastercard: 'Mastercard', qr_code: 'QR', momo: 'MoMo', zalopay: 'ZaloPay', vnpay: 'VNPay', contactless: 'Không chạm' }[k.slice(8)] || k.slice(8)));
  if (pay.length) rows.push(['💳', 'Thanh toán: ' + pay.join(', ')]);
  const fuel = Object.keys(t).filter(k => k.startsWith('fuel:') && yes(t[k])).map(k => ({ octane_92: 'A92', octane_95: 'A95/RON95', e5: 'E5 RON92', diesel: 'Dầu DO', octane_97: 'RON97' }[k.slice(5)] || k.slice(5)));
  if (fuel.length) rows.push(['⛽', 'Nhiên liệu: ' + fuel.join(', ')]);
  if (t.socket || Object.keys(t).some(k => k.startsWith('socket:'))) {
    const s = Object.keys(t).filter(k => k.startsWith('socket:') && !k.includes(':output')).map(k => `${k.slice(7).replace(/_/g, ' ')}${/^\d+$/.test(t[k]) ? ' ×' + t[k] : ''}`);
    if (s.length) rows.push(['🔌', 'Đầu sạc: ' + s.join(', ')]);
  }
  if (t.level) rows.push(['🏬', 'Tầng: ' + t.level]);
  if (t.description) rows.push(['📝', t.description]);
  return rows;
}
