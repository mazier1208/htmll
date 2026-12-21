// Xếp hạng kết quả tìm kiếm theo thứ tự ưu tiên:
//   1. Lịch sử (nơi bạn đã chọn trước đây, và nơi đã lưu)
//   2. Gần bạn
//   3. Nơi nổi tiếng
//   4. Nơi xa bạn
//   5. Ít liên quan
// Không phụ thuộc DOM để kiểm thử được bằng Node.

import { haversine } from './util.js';

export const NEAR_M = 10000;          // trong 10 km tính là "gần bạn"
const FAR_FAMOUS_M = 300000;          // nơi nổi tiếng nhưng xa > 300 km vẫn xếp sau nơi nổi tiếng gần hơn

export const TIERS = [
  { id: 'history', title: 'Lịch sử' },
  { id: 'near', title: 'Gần bạn' },
  { id: 'famous', title: 'Nơi nổi tiếng' },
  { id: 'far', title: 'Xa hơn' },
  { id: 'other', title: 'Kết quả khác' }
];

// "Hồ Hoàn Kiếm" → "ho hoan kiem"
export function normalizeVi(s = '') {
  return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
}
const tokens = s => normalizeVi(s).split(' ').filter(Boolean);

// Viết tắt hay gặp khi gõ tìm
const ALIAS = { hn: ['ha', 'noi'], hcm: ['ho', 'chi', 'minh'], sg: ['sai', 'gon'], tp: ['thanh', 'pho'], q: ['quan'], p: ['phuong'], bv: ['benh', 'vien'], dh: ['dai', 'hoc'], ks: ['khach', 'san'], cv: ['cong', 'vien'] };

// Từ đang gõ dở (từ cuối) được khớp theo đầu từ; các từ đã gõ xong phải khớp nguyên từ
function tokenHit(qt, words, partial) {
  if (words.some(w => w === qt || (partial && qt.length >= 1 && w.startsWith(qt)))) return true;
  if (/^\d+$/.test(qt)) return words.some(w => w.replace(/\D/g, '') === qt);
  return false;
}

// Mức liên quan giữa câu tìm và địa điểm: 0…1
export function relevance(q, p) {
  const qt = tokens(q);
  if (!qt.length) return { name: 0, all: 0, phrase: false };
  const nameW = tokens(p.name);
  const allW = nameW.concat(tokens(p.address), tokens(p.fullAddress), tokens(p.category));
  const lastI = qt.length - 1, typing = !/\s$/.test(q);
  const hit = (t, i, words) => tokenHit(t, words, typing && i === lastI) || (ALIAS[t] && ALIAS[t].every(a => words.includes(a)));
  const name = qt.filter((t, i) => hit(t, i, nameW)).length / qt.length;
  const all = qt.filter((t, i) => hit(t, i, allW)).length / qt.length;
  const nq = qt.join(' '), nn = nameW.join(' ');
  const whole = qt.every(t => nameW.includes(t));                    // khớp nguyên từ, không tính gõ dở
  const lq = q.toLowerCase().trim(), accented = lq !== normalizeVi(lq) && String(p.name || '').toLowerCase().includes(lq);
  // Cùng tên đường nhưng khác số nhà ("47 Lý Thái Tổ" ≠ "35 Lý Thái Tổ")
  const numMismatch = /^\d/.test(qt[0]) && /^\d/.test(nameW[0] || '') && qt[0] !== nameW[0] && !(typing && qt.length === 1 && nameW[0].startsWith(qt[0]));
  return { name, all, whole, accented, numMismatch, phrase: nn.includes(nq), exact: nn === nq, starts: nn.startsWith(nq) };
}

export function isRelevant(r) {
  if (r.numMismatch) return false;
  return r.phrase || r.name >= 0.75 || (r.all === 1 && r.name >= 0.5);
}

// Độ nổi tiếng: 0…1, dựa trên loại địa điểm, độ quan trọng (Nominatim), Wikipedia/Wikidata
const FAMOUS_TYPES = {
  country: 1, state: 1, province: 1, city: 0.95, town: 0.7, municipality: 0.7,
  aerodrome: 0.95, airport: 0.95, island: 0.8, archipelago: 0.85, bay: 0.8, national_park: 0.85,
  attraction: 0.75, museum: 0.75, theme_park: 0.8, zoo: 0.75, stadium: 0.75, castle: 0.8,
  monument: 0.7, memorial: 0.6, ruins: 0.6, historic: 0.6, archaeological_site: 0.6,
  university: 0.55, station: 0.7, bus_station: 0.6, ferry_terminal: 0.55, mall: 0.5,
  peak: 0.6, volcano: 0.6, waterfall: 0.7, beach: 0.65, cave_entrance: 0.65, lake: 0.55,
  viewpoint: 0.5, theatre: 0.6, cathedral: 0.7, pagoda: 0.55, hospital: 0.45, district: 0.5, county: 0.5
};
const FAMOUS_CAT_VI = { 'Thành phố': 0.95, 'Sân bay': 0.95, 'Điểm du lịch': 0.75, 'Bảo tàng': 0.75, 'Đảo': 0.8, 'Đỉnh núi': 0.6, 'Ga tàu': 0.7, 'Bến xe': 0.6, 'Trung tâm thương mại': 0.5, 'Trường đại học': 0.55, 'Thị xã/Thị trấn': 0.7, 'Điểm ngắm cảnh': 0.5 };
const FAMOUS_NAME = /^(san bay|ga |ben xe|bao tang|nha hat|lang |van mieu|hoang thanh|vuon quoc gia|vinh |dao |nui |thac |nha tho lon|cho ben thanh|pho di bo|cau long bien|cau rong|landmark|ho hoan kiem|ho tay|dinh doc lap)/;

export function prominence(p) {
  let s = Math.max(FAMOUS_TYPES[p.osmValue] || 0, FAMOUS_TYPES[p.placeType] || 0, FAMOUS_CAT_VI[p.category] || 0);
  if (p.importance != null) s = Math.max(s, Math.min(1, (p.importance - 0.2) * 2));
  if (p.wiki) s = Math.max(s, 0.7);
  if (FAMOUS_NAME.test(normalizeVi(p.name) + ' ')) s = Math.max(s, 0.6);
  if (p.extent) {                       // vùng rộng (khu du lịch, công viên lớn, thành phố…)
    const [w, n, e, so] = p.extent;
    const km = haversine([w, n], [e, so]) / 1000;
    if (km > 1.5) s = Math.max(s, Math.min(0.8, 0.4 + km / 50));
  }
  return s;
}
export const isFamous = p => prominence(p) >= 0.55;

function keyOf(p) {
  if (p.osm) return 'o:' + p.osm;
  if (p.ref) return 'r:' + p.ref.provider + p.ref.id;
  if (p.lngLat) return 'n:' + normalizeVi(p.name) + '|' + p.lngLat[0].toFixed(3) + ',' + p.lngLat[1].toFixed(3);
  return 'n:' + normalizeVi(p.name) + '|' + normalizeVi(p.address);
}
function samePlace(a, b) {
  if (keyOf(a) === keyOf(b)) return true;
  if (a.lngLat && b.lngLat && haversine(a.lngLat, b.lngLat) < 60 && normalizeVi(a.name) === normalizeVi(b.name)) return true;
  if (a.ref && b.ref) return a.ref.provider === b.ref.provider && a.ref.id === b.ref.id;
  return false;
}

// Tìm trong lịch sử + nơi đã lưu – chạy ngay khi gõ, không cần mạng
export function matchHistory(q, history = [], saved = [], near = null, limit = 4) {
  const out = [];
  const add = (p, src, order) => {
    if (!p?.name || out.some(o => samePlace(o.place, p))) return;
    const r = relevance(q, p);
    if (!isRelevant(r)) return;
    const place = { ...p };
    if (near && p.lngLat) place.distance = haversine(near, p.lngLat);
    // liên quan hơn lên trước; cùng mức thì gần đây/dùng nhiều lên trước
    const score = (r.exact ? 3 : r.starts ? 2 : r.phrase ? 1.5 : 0) + r.name + r.all * 0.5 + Math.min(p.hits || 1, 5) * 0.15 - order * 0.02;
    out.push({ place, tier: 'history', src, score });
  };
  history.forEach((p, i) => add(p, 'history', i));
  saved.forEach((p, i) => add(p, 'saved', i));
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// Xếp hạng toàn bộ: trả về [{ place, tier }]
export function rankResults({ q, near = null, results = [], history = [], saved = [] }) {
  const hist = matchHistory(q, history, saved, near);
  const seen = hist.map(h => h.place);
  const rows = [];
  results.forEach((p, i) => {
    if (!p || seen.some(s => samePlace(s, p))) return;
    seen.push(p);
    const place = { ...p };
    if (near && place.lngLat) place.distance = haversine(near, place.lngLat);
    const r = relevance(q, place);
    const fame = prominence(place);
    const d = place.distance;
    let tier;
    if (!isRelevant(r) && !place.addrMatch) tier = 'other';   // kết quả tìm theo địa chỉ đã được lọc khớp sẵn
    else if (d != null && d <= NEAR_M) tier = 'near';
    else if (fame >= 0.55) tier = 'famous';
    else tier = 'far';
    rows.push({ place, tier, r, fame, i });
  });
  const T = id => TIERS.findIndex(t => t.id === id);
  const dist = x => x.place.distance ?? Infinity;
  const ar = x => x.place.addrRank ?? 9;   // địa chỉ đúng số nhà → ước lượng → đường → xã/phường
  rows.sort((a, b) => {
    if (a.tier !== b.tier) return T(a.tier) - T(b.tier);
    if (ar(a) !== ar(b)) return ar(a) - ar(b);
    switch (a.tier) {
      case 'near': {
        // gần nhất trước, có ưu tiên tên khớp tốt hơn
        // gõ có dấu khớp đúng / tên trùng hẳn / khớp nguyên từ → coi như gần hơn
        const f = r => (r.exact || r.accented ? 0.5 : r.whole ? 0.7 : r.starts ? 0.85 : 1);
        const k = x => dist(x) * f(x.r);
        return k(a) - k(b) || a.i - b.i;
      }
      case 'famous': {
        const band = x => (dist(x) > FAR_FAMOUS_M ? 1 : 0);
        return band(a) - band(b) || b.fame - a.fame || dist(a) - dist(b) || a.i - b.i;
      }
      case 'far':
      case 'other':
        // không có toạ độ (Vietmap/Goong) → giữ thứ tự của nhà cung cấp, sau các mục có khoảng cách
        return (dist(a) - dist(b)) || a.i - b.i;
    }
    return 0;
  });
  return hist.map(h => ({ place: h.place, tier: 'history', src: h.src }))
    .concat(rows.map(x => ({ place: x.place, tier: x.tier })));
}
