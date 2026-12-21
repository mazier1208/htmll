// Mô hình tắc đường.
//  1) Dự báo theo giờ cao điểm ở các đô thị lớn (không cần mạng, luôn có)
//  2) Dữ liệu trực tiếp (TomTom Traffic Flow, nếu có API key) – áp lên đoạn đường gần điểm đo
//  3) Báo cáo tắc do chính người dùng / ứng dụng tự phát hiện khi đang đi
// Kết quả là hệ số tốc độ (0..1) cho từng đoạn đường: 1 = thông thoáng.

export const CITIES = [
  { name: 'Hà Nội', bbox: [105.70, 20.93, 105.97, 21.12], weight: 1 },
  { name: 'TP. Hồ Chí Minh', bbox: [106.55, 10.68, 106.86, 10.92], weight: 1 },
  { name: 'Đà Nẵng', bbox: [108.13, 15.97, 108.27, 16.10], weight: 0.6 },
  { name: 'Hải Phòng', bbox: [106.62, 20.79, 106.75, 20.89], weight: 0.6 },
  { name: 'Cần Thơ', bbox: [105.72, 9.98, 105.82, 10.07], weight: 0.5 },
  { name: 'Biên Hoà', bbox: [106.78, 10.90, 106.90, 10.99], weight: 0.6 },
  { name: 'Thủ Dầu Một', bbox: [106.62, 10.93, 106.74, 11.03], weight: 0.6 },
  { name: 'Nha Trang', bbox: [109.15, 12.20, 109.23, 12.29], weight: 0.4 },
  { name: 'Huế', bbox: [107.54, 16.42, 107.63, 16.50], weight: 0.4 },
  { name: 'Vinh', bbox: [105.64, 18.64, 105.72, 18.71], weight: 0.4 }
];

export function cityWeight(lon, lat) {
  for (const c of CITIES) {
    const b = c.bbox;
    if (lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]) return c.weight;
  }
  return 0;
}

const bump = (t, center, half) => Math.max(0, 1 - Math.abs(t - center) / half);

// Cường độ cao điểm 0..1 theo giờ địa phương Việt Nam (UTC+7)
export function peakIntensity(date = new Date()) {
  const vn = new Date(date.getTime() + (date.getTimezoneOffset() + 420) * 60000);
  const h = vn.getHours() + vn.getMinutes() / 60;
  const dow = vn.getDay(); // 0 = Chủ Nhật
  let v = Math.max(
    bump(h, 7.75, 1.4),     // sáng 6:20 – 9:10, đỉnh 7:45
    bump(h, 17.6, 1.7),     // chiều 15:55 – 19:20, đỉnh 17:35
    0.35 * bump(h, 12, 1),  // trưa
    h >= 9 && h <= 16 ? 0.25 : 0,
    h >= 19 && h <= 21 ? 0.25 : 0
  );
  if (dow === 6) v *= 0.65;
  if (dow === 0) v *= 0.45;
  return Math.min(1, v);
}

// Mức giảm tốc tối đa theo loại đường khi cao điểm trong đô thị
const CLASS_RED = {
  motorway: 0.25, motorway_link: 0.35, trunk: 0.6, trunk_link: 0.55, primary: 0.65, primary_link: 0.55,
  secondary: 0.6, secondary_link: 0.5, tertiary: 0.45, tertiary_link: 0.4, unclassified: 0.3,
  residential: 0.2, living_street: 0.1, service: 0.1
};
const VEHICLE_SENS = { car: 1, motorbike: 0.6, bike: 0.25, foot: 0 };

export function predictedFactor(highway, lon, lat, vehicle, intensity) {
  const w = cityWeight(lon, lat);
  const red = (CLASS_RED[highway] || 0) * (w || 0.15) * intensity * (VEHICLE_SENS[vehicle] ?? 1);
  return Math.max(0.2, 1 - red);
}

export function levelOf(factor) {
  return factor < 0.55 ? 'jam' : factor < 0.78 ? 'slow' : 'free';
}

// Lưới không gian đơn giản để khớp dữ liệu giao thông/báo cáo với đoạn đường
export class PointGrid {
  constructor(cell = 0.0006) { this.cell = cell; this.map = new Map(); }
  key(x, y) { return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)}`; }
  add(lon, lat, item) {
    const k = this.key(lon, lat);
    let a = this.map.get(k);
    if (!a) this.map.set(k, a = []);
    a.push({ lon, lat, item });
  }
  near(lon, lat, maxM) {
    const cx = Math.floor(lon / this.cell), cy = Math.floor(lat / this.cell);
    let best = null, bd = maxM;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const a = this.map.get(`${cx + dx},${cy + dy}`);
      if (!a) continue;
      for (const p of a) {
        const d = Math.hypot((p.lon - lon) * 111320 * Math.cos(lat * Math.PI / 180), (p.lat - lat) * 110540);
        if (d < bd) { bd = d; best = p.item; }
      }
    }
    return best;
  }
}
