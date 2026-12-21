// Tiện ích chung: hình học, định dạng, mạng, giao diện nhỏ

const R = 6371008.8;
const rad = d => d * Math.PI / 180;
const deg = r => r * 180 / Math.PI;

export function haversine(a, b) {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function bearing(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function interpolate(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Chiếu điểm lên đường gấp khúc. Trả về vị trí gần nhất, chỉ số đoạn, khoảng cách dọc tuyến.
export function projectOnLine(pt, coords, cum, fromIdx = 0, toIdx = coords.length - 1) {
  let best = { dist: Infinity, idx: 0, t: 0, point: coords[0], along: 0 };
  const kx = Math.cos(rad(pt[1])) * 111320, ky = 110540;
  for (let i = Math.max(0, fromIdx); i < Math.min(toIdx, coords.length - 1); i++) {
    const a = coords[i], b = coords[i + 1];
    const ax = (a[0] - pt[0]) * kx, ay = (a[1] - pt[1]) * ky;
    const bx = (b[0] - pt[0]) * kx, by = (b[1] - pt[1]) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + dx * t, py = ay + dy * t;
    const d = Math.hypot(px, py);
    if (d < best.dist) {
      const segLen = cum[i + 1] - cum[i];
      best = { dist: d, idx: i, t, point: interpolate(a, b, t), along: cum[i] + segLen * t };
    }
  }
  return best;
}

export function cumulative(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + haversine(coords[i - 1], coords[i]));
  return cum;
}

// Điểm tại khoảng cách d dọc tuyến
export function pointAlong(coords, cum, d) {
  if (d <= 0) return { point: coords[0], idx: 0 };
  const total = cum[cum.length - 1];
  if (d >= total) return { point: coords[coords.length - 1], idx: coords.length - 2 };
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
  const seg = cum[hi] - cum[lo];
  return { point: interpolate(coords[lo], coords[hi], seg ? (d - cum[lo]) / seg : 0), idx: lo };
}

export function bboxOf(coords, pad = 0) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of coords) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  return [minX - pad, minY - pad, maxX + pad, maxY + pad];
}

// ---- Định dạng ----
export function fmtDist(m) {
  if (m == null || isNaN(m)) return '';
  if (m < 1000) return `${Math.max(0, Math.round(m / (m < 100 ? 5 : 10)) * (m < 100 ? 5 : 10))} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',')} km`;
}

export function fmtDur(s) {
  const min = Math.round(s / 60);
  if (min < 1) return '< 1 phút';
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h >= 24) { const d = Math.floor(h / 24); return `${d} ngày ${h % 24} giờ`; }
  return m ? `${h} giờ ${m} phút` : `${h} giờ`;
}

export function fmtClock(date) {
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function fmtCoord(lngLat) {
  return `${lngLat[1].toFixed(6)}, ${lngLat[0].toFixed(6)}`;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---- Mạng ----
export async function fetchJSON(url, opts = {}) {
  const { timeout = 15000, ...rest } = opts;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  if (rest.signal) rest.signal.addEventListener('abort', () => ctl.abort());
  try {
    const r = await fetch(url, { ...rest, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ---- Giao diện nhỏ ----
let toastTimer;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Âm báo (Web Audio) – dùng cho cảnh báo quá tốc độ / camera
let audioCtx;
export function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* bỏ qua */ }
}
export function beep(freq = 880, ms = 160, times = 1) {
  if (!audioCtx) return;
  for (let i = 0; i < times; i++) {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    const t0 = audioCtx.currentTime + i * (ms / 1000 + 0.08);
    o.frequency.value = freq; o.type = 'square';
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0); o.stop(t0 + ms / 1000 + 0.02);
  }
}
