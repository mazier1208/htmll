// Địa chỉ Việt Nam: tách số nhà / đường / thôn / phường-xã / quận-huyện / tỉnh,
// và bảng 34 tỉnh, thành sau sắp xếp đơn vị hành chính (hiệu lực 01/07/2025) kèm tên các tỉnh cũ đã nhập vào.
// Không phụ thuộc DOM để kiểm thử bằng Node.

import { normalizeVi } from './rank.js';

// [tên hiện nay, [tỉnh cũ đã nhập vào], [cách viết khác / viết tắt]]
export const PROVINCES = [
  ['Hà Nội', [], ['hn', 'hanoi', 'thu do ha noi']],
  ['Huế', ['Thừa Thiên Huế'], ['thua thien hue', 'tt hue']],
  ['Lai Châu', [], []], ['Điện Biên', [], []], ['Sơn La', [], []], ['Lạng Sơn', [], []],
  ['Quảng Ninh', [], []], ['Thanh Hóa', [], ['thanh hoa']], ['Nghệ An', [], []], ['Hà Tĩnh', [], []], ['Cao Bằng', [], []],
  ['Tuyên Quang', ['Hà Giang'], []],
  ['Lào Cai', ['Yên Bái'], []],
  ['Thái Nguyên', ['Bắc Kạn'], ['bac can']],
  ['Phú Thọ', ['Vĩnh Phúc', 'Hòa Bình'], []],
  ['Bắc Ninh', ['Bắc Giang'], []],
  ['Hưng Yên', ['Thái Bình'], []],
  ['Hải Phòng', ['Hải Dương'], ['hp']],
  ['Ninh Bình', ['Hà Nam', 'Nam Định'], []],
  ['Quảng Trị', ['Quảng Bình'], []],
  ['Đà Nẵng', ['Quảng Nam'], ['dn', 'danang']],
  ['Quảng Ngãi', ['Kon Tum'], ['kontum']],
  ['Gia Lai', ['Bình Định'], []],
  ['Khánh Hòa', ['Ninh Thuận'], []],
  ['Lâm Đồng', ['Đắk Nông', 'Bình Thuận'], ['dak nong', 'dac nong']],
  ['Đắk Lắk', ['Phú Yên'], ['dac lac', 'dak lak', 'daklak']],
  ['Hồ Chí Minh', ['Bình Dương', 'Bà Rịa - Vũng Tàu'], ['hcm', 'tp hcm', 'tphcm', 'sai gon', 'saigon', 'sg', 'ba ria vung tau', 'brvt', 'vung tau', 'thanh pho ho chi minh']],
  ['Đồng Nai', ['Bình Phước'], []],
  ['Tây Ninh', ['Long An'], []],
  ['Cần Thơ', ['Sóc Trăng', 'Hậu Giang'], []],
  ['Vĩnh Long', ['Bến Tre', 'Trà Vinh'], []],
  ['Đồng Tháp', ['Tiền Giang'], []],
  ['Cà Mau', ['Bạc Liêu'], []],
  ['An Giang', ['Kiên Giang'], []]
];
export const CITY_LEVEL = new Set(['Hà Nội', 'Huế', 'Hải Phòng', 'Đà Nẵng', 'Hồ Chí Minh', 'Cần Thơ']);

// tên chuẩn hoá (không dấu) → { name: tên hiện nay, old: tên cũ nếu là tỉnh đã nhập }
const LOOKUP = new Map();
for (const [name, olds, alias] of PROVINCES) {
  LOOKUP.set(normalizeVi(name), { name });
  for (const a of alias) LOOKUP.set(normalizeVi(a), { name });
  for (const o of olds) LOOKUP.set(normalizeVi(o), { name, old: o });
}
LOOKUP.set('ba ria', { name: 'Hồ Chí Minh', old: 'Bà Rịa - Vũng Tàu' });

/** "Bắc Giang" → { name: 'Bắc Ninh', old: 'Bắc Giang' }; "tỉnh Thanh Hoá" → { name: 'Thanh Hóa' } */
export function findProvince(text) {
  const n = normalizeVi(text).replace(/^(tinh|thanh pho|tp)\s+/, '');
  return LOOKUP.get(n) || null;
}
/** Tên tỉnh hiện nay cho một tên tỉnh (có thể là tỉnh cũ) */
export function currentProvince(text) { return findProvince(text)?.name || null; }
export function provinceNames(name) {
  const row = PROVINCES.find(r => r[0] === name);
  return row ? [row[0], ...row[1]] : [name];
}

const WARD = /^(phường|phuong|xã|xa|thị trấn|thi tran|đặc khu|dac khu)\s+(.+)$/iu;
const DIST = /^(quận|quan|huyện|huyen|thị xã|thi xa|thành phố|thanh pho)\s+(.+)$/iu;
const PROV = /^(tỉnh|tinh)\s+(.+)$/iu;
const HAMLET = /^(thôn|thon|xóm|xom|ấp|ap|bản|ban|khu phố|khu pho|khu|tổ dân phố|to dan pho|tdp|làng|lang|khối|khoi)\s+(.+)$/iu;
const ALLEY = /^(ngõ|ngo|ngách|ngach|hẻm|hem|kiệt|kiet|hẻm số|ngõ số)\s+(\d+[a-z]?(?:\/\d+[a-z]?)*)\s+(.+)$/iu;
const HOUSE = /^(?:số\s*(?:nhà\s*)?|so\s*(?:nha\s*)?|sn\s*)?(\d+[a-z]?(?:[\/-]\d+[a-z]?)*)\s*,?\s+(.+)$/iu;

/** Mở rộng viết tắt hay gặp: P. → Phường, Q. → Quận, TP → Thành phố, TX → Thị xã, TT → Thị trấn, H. → Huyện */
export function expandAbbr(q) {
  return q
    .replace(/(^|[\s,])(p|f)\.\s*/gi, '$1Phường ')
    .replace(/(^|[\s,])q\.\s*/gi, '$1Quận ')
    .replace(/(^|[\s,])h\.\s*/gi, '$1Huyện ')
    .replace(/(^|[\s,])x\.\s*/gi, '$1Xã ')
    .replace(/(^|[\s,])(tp|t\.p)\.?\s+(?!hcm\b)/gi, '$1Thành phố ')
    .replace(/(^|[\s,])tx\.?\s+/gi, '$1Thị xã ')
    .replace(/(^|[\s,])tt\.?\s+(?!hue\b)/gi, '$1Thị trấn ')
    .replace(/(^|[\s,])(đ|d)\.\s*/gi, '$1Đường ')
    .replace(/\s+/g, ' ').trim();
}

const stripStreet = s => s.replace(/^(đường|duong|phố|pho|đại lộ|dai lo)\s+/i, '').trim();

/**
 * Tách địa chỉ Việt Nam.
 * "Số 35 Lý Thái Tổ, P. Đông Ngàn, TX Từ Sơn, Bắc Ninh" →
 *   { house: '35', street: 'Lý Thái Tổ', ward: 'Đông Ngàn', district: 'Từ Sơn', province: 'Bắc Ninh', ... }
 */
export function parseVnAddress(input) {
  const out = { house: '', alley: '', street: '', hamlet: '', ward: '', district: '', province: '', provinceOld: '', rest: [] };
  if (!input) return out;
  let s = expandAbbr(input);
  // Thêm dấu phẩy trước các cấp hành chính khi người dùng gõ liền: "... phường A huyện B tỉnh C"
  s = s.replace(/\s+(?=(phường|thị trấn|quận|huyện|thị xã|tỉnh|thôn|xóm)\s)/gi, ', ')
    .replace(/(?<!(?:thị|đường|phố|duong|pho))\s+(?=xã\s)/gi, ', ');
  let segs = s.split(/\s*,\s*/).map(x => x.trim()).filter(Boolean);
  // Tỉnh ở cuối, không có dấu phẩy: "35 Lý Thái Tổ Bắc Ninh"
  if (segs.length) {
    const last = segs[segs.length - 1];
    if (!findProvince(last)) {
      const w = last.split(' ');
      for (let k = Math.min(4, w.length - 1); k >= 1; k--) {
        const tail = w.slice(-k).join(' ');
        if (findProvince(tail) && w.length - k >= 1) { segs[segs.length - 1] = w.slice(0, -k).join(' '); segs.push(tail); break; }
      }
    }
  }
  segs.forEach((seg, i) => {
    let m;
    const lastSeg = i === segs.length - 1 && i > 0;
    if ((m = PROV.exec(seg))) { const p = findProvince(m[2]); out.province = p?.name || m[2]; if (p?.old) out.provinceOld = p.old; return; }
    if (lastSeg && findProvince(seg)) { const p = findProvince(seg); out.province = p.name; if (p.old) out.provinceOld = p.old; return; }
    if ((m = DIST.exec(seg))) {
      // "Thành phố Hà Nội" ở cuối là cấp tỉnh
      const p = lastSeg && /^(thành phố|thanh pho)$/i.test(m[1]) ? findProvince(m[2]) : null;
      if (p && CITY_LEVEL.has(p.name)) { out.province = p.name; return; }
      if (!out.district) { out.district = m[2]; return; }
    }
    if ((m = WARD.exec(seg)) && !out.ward) { out.ward = m[2]; return; }
    if ((m = HAMLET.exec(seg)) && !out.hamlet) { out.hamlet = seg; return; }
    if (i === 0) {
      if ((m = ALLEY.exec(seg))) { out.alley = `${m[1]} ${m[2]}`; out.street = stripStreet(m[3]); return; }
      if ((m = HOUSE.exec(seg))) {
        out.house = m[1];
        let rest = m[2];
        const a = ALLEY.exec(rest);
        if (a) { out.alley = `${a[1]} ${a[2]}`; rest = a[3]; }
        out.street = stripStreet(rest);
        return;
      }
      if (/^(đường|duong|phố|pho|đại lộ)\s+/i.test(seg)) { out.street = stripStreet(seg); return; }
    }
    out.rest.push(seg);
  });
  return out;
}

/** Có phải câu tìm dạng địa chỉ (không chỉ là tên một địa điểm)? */
export function isAddressLike(a) {
  return !!(a.house || a.alley || a.ward || a.district || a.hamlet || (a.province && (a.street || a.rest.length)));
}

/** Số nhà chính: "35/12B" → 35 */
export const houseNum = h => { const m = /^(\d+)/.exec(String(h || '')); return m ? +m[1] : null; };
