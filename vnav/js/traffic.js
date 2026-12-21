// Tình trạng giao thông:
//  • Dự báo theo giờ cao điểm (luôn có, không cần mạng) – mô hình trong router/traffic-model.js
//  • Báo cáo tắc đường: do người dùng bấm "Báo tắc đường" hoặc app tự phát hiện khi xe đứng yên lâu
//    trên đoạn đường lẽ ra phải chạy nhanh. Báo cáo tự hết hạn sau 45 phút.
//  • Dữ liệu trực tiếp TomTom Traffic Flow (tuỳ chọn, cần API key miễn phí của người dùng)

import { haversine, pointAlong, fetchJSON } from './util.js';
import { store } from './store.js';
import { peakIntensity, predictedFactor, levelOf } from './router/traffic-model.js';

const KEY = 'vnav.jams';
const TTL = 45 * 60 * 1000;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

export function activeReports() {
  const now = Date.now();
  const list = load().filter(r => now - r.t < TTL);
  // Báo cáo cũ dần bớt nặng: hệ số tiến dần về 1 khi gần hết hạn
  return list.map(r => {
    const age = (now - r.t) / TTL;
    return { ...r, factor: r.factor + (1 - r.factor) * Math.max(0, age - 0.5) * 2 };
  });
}

export function addReport(lngLat, bearing = null, { factor = 0.2, source = 'user' } = {}) {
  const now = Date.now();
  const list = load().filter(r => now - r.t < TTL && haversine(r.lngLat, lngLat) > 40);
  list.push({ lngLat, bearing, factor, source, t: now });
  localStorage.setItem(KEY, JSON.stringify(list.slice(-200)));
}

/** Rải thêm điểm phụ trên một đoạn báo cáo để phủ cả đoạn đường (~80 m / điểm). */
export function reportsAlong(coords, cum, fromAlong, toAlong, bearing, opts) {
  for (let a = fromAlong; a <= toAlong; a += 80) addReport(pointAlong(coords, cum, a).point, bearing, opts);
}

// ---------------- TomTom Traffic Flow ----------------
const TT = 'https://api.tomtom.com/traffic/services/4/flowSegmentData/relative0/10/json';

function densify(coords, step = 20) {
  const out = [];
  for (let i = 0; i < coords.length; i++) {
    out.push(coords[i]);
    if (i + 1 < coords.length) {
      const d = haversine(coords[i], coords[i + 1]);
      const n = Math.floor(d / step);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        out.push([coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t]);
      }
    }
  }
  return out;
}

/** Lấy tốc độ thực tế tại tối đa `max` điểm dọc tuyến. Trả về danh sách đoạn đường có tỉ lệ tốc độ hiện tại / bình thường. */
export async function liveFlowAlong(route, key, { max = 16, signal } = {}) {
  if (!key) return [];
  const step = Math.max(350, route.distance / max);
  const pts = [];
  for (let a = step / 2; a < route.distance && pts.length < max; a += step) pts.push(pointAlong(route.coords, route.cum, a).point);
  const seen = new Set();
  const res = await Promise.allSettled(pts.map(p => fetchJSON(`${TT}?point=${p[1].toFixed(6)},${p[0].toFixed(6)}&unit=KMPH&key=${encodeURIComponent(key)}`, { timeout: 9000, signal })));
  const segs = [];
  let ok = 0;
  for (const r of res) {
    if (r.status !== 'fulfilled') continue;
    const f = r.value?.flowSegmentData;
    if (!f?.coordinates?.coordinate?.length) continue;
    ok++;
    const coords = f.coordinates.coordinate.map(c => [c.longitude, c.latitude]);
    const sig = coords[0].join() + coords[coords.length - 1].join();
    if (seen.has(sig)) continue;
    seen.add(sig);
    segs.push({
      coords: densify(coords), closure: !!f.roadClosure,
      ratio: f.freeFlowSpeed ? f.currentSpeed / f.freeFlowSpeed : 1,
      current: f.currentSpeed, free: f.freeFlowSpeed, confidence: f.confidence
    });
  }
  if (!ok && res.some(r => r.status === 'rejected')) {
    const e = res.find(r => r.status === 'rejected').reason;
    throw new Error('TomTom: ' + (e?.message || 'lỗi kết nối'));
  }
  return segs;
}

export function flowTileUrl(key) {
  return `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(key)}&tileSize=256`;
}

// ---------------- Phân tích tuyến ----------------

/** Gom các đoạn chậm/tắc liên tiếp thành danh sách cảnh báo để hiển thị và đọc bằng giọng nói. */
export function jamsOnRoute(route) {
  const { congestion, segDur, segFree, cum, steps } = route;
  if (!congestion?.length) return [];
  const jams = [];
  let cur = null;
  for (let i = 0; i < congestion.length; i++) {
    const lv = congestion[i];
    if (lv === 'free') {
      if (cur && cum[i] - cur.endAlong > 120) { jams.push(cur); cur = null; }
      continue;
    }
    if (!cur) cur = { startAlong: cum[i], endAlong: cum[i + 1], level: lv, delay: 0, startIdx: i };
    cur.endAlong = cum[i + 1];
    if (lv === 'jam') cur.level = 'jam';
    cur.delay += Math.max(0, (segDur?.[i] || 0) - (segFree?.[i] || 0));
  }
  if (cur) jams.push(cur);
  const nameAt = along => {
    let n = '';
    for (const s of steps || []) { if (s.along <= along + 1) n = s.name || n; else break; }
    return n;
  };
  return jams
    .filter(j => j.endAlong - j.startAlong > 150 || j.delay > 30)
    .map(j => ({ ...j, length: j.endAlong - j.startAlong, name: nameAt(j.startAlong), point: route.coords[j.startIdx] }));
}

export function trafficSummary(route) {
  const jams = route.jams || [];
  const delay = Math.max(0, route.duration - (route.freeDuration || route.duration));
  return { count: jams.length, jamCount: jams.filter(j => j.level === 'jam').length, delay, source: route.trafficSource || 'none' };
}

/** Với tuyến từ máy chủ OSRM (không có loại đường từng đoạn), ước lượng tắc theo giờ cao điểm. */
export function annotatePredicted(route, vehicle, date = new Date()) {
  const intensity = peakIntensity(date);
  const n = route.coords.length - 1;
  const congestion = [], segDur = [], segFree = [];
  let dur = 0;
  for (let i = 0; i < n; i++) {
    const d = route.cum[i + 1] - route.cum[i];
    const ff = route.duration * (d / Math.max(1, route.distance));
    const m = route.coords[i];
    const f = predictedFactor('tertiary', m[0], m[1], vehicle, intensity); // không biết loại đường → mức trung bình
    congestion.push(levelOf(f));
    segFree.push(ff); segDur.push(ff / f); dur += ff / f;
  }
  return { ...route, congestion, segDur, segFree, freeDuration: route.duration, duration: dur, trafficSource: 'predicted', trafficIntensity: intensity };
}

export function trafficEnabled() { return store.s.traffic !== false; }
