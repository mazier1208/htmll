// Điều phối tìm đường: ưu tiên bộ định tuyến VNav chạy ngay trên máy (A* trên dữ liệu OSM),
// dùng máy chủ OSRM khi quãng đường quá dài hoặc không tải được dữ liệu đường.

import { getRoutes } from '../routing.js';
import { haversine } from '../util.js';
import { peakIntensity } from './traffic-model.js';
import { activeReports, liveFlowAlong, jamsOnRoute, annotatePredicted } from '../traffic.js';

// Giới hạn quãng đường (đường chim bay, m) để tự tính trên máy
const LOCAL_MAX = { car: 60000, motorbike: 60000, bike: 30000, foot: 15000 };

let worker = null, seq = 0;
const pending = new Map();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = e => {
    const m = e.data, p = pending.get(m.id);
    if (!p) return;
    if (m.type === 'progress') { p.onProgress?.(m.text); return; }
    pending.delete(m.id);
    if (m.type === 'result') p.resolve(m.routes); else p.reject(new Error(m.message));
  };
  worker.onerror = e => {
    for (const p of pending.values()) p.reject(new Error(e.message || 'Lỗi bộ định tuyến'));
    pending.clear();
    worker.terminate(); worker = null;
  };
  return worker;
}

function callWorker(msg, onProgress, signal) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject, onProgress });
    signal?.addEventListener('abort', () => { pending.delete(id); reject(new DOMException('Aborted', 'AbortError')); });
    getWorker().postMessage({ ...msg, id, type: 'route' });
  });
}

function crowDistance(wps) {
  let d = 0;
  for (let i = 1; i < wps.length; i++) d += haversine(wps[i - 1], wps[i]);
  return d;
}

/**
 * opts: { engine:'vnav'|'osrm', mode:'fastest'|'shortest', traffic:bool, tomtomKey, avoidHighway, avoidToll, avoidFerry,
 *         bearing, signal, onProgress, reuse }
 */
export async function findRoutes(waypoints, vehicle, opts = {}) {
  const { engine = 'vnav', mode = 'fastest', traffic = true, tomtomKey = '', signal, onProgress } = opts;
  const intensity = traffic ? peakIntensity() : 0;
  const local = engine === 'vnav' && crowDistance(waypoints) <= LOCAL_MAX[vehicle] && typeof Worker !== 'undefined';
  // Tránh cao tốc / thu phí: bộ định tuyến trên máy chưa hỗ trợ → dùng OSRM nếu người dùng yêu cầu (trừ xe máy luôn tránh cao tốc)
  const needsServerAvoid = (opts.avoidToll || opts.avoidFerry || (opts.avoidHighway && vehicle === 'car'));
  let routes = null, note = '';

  if (local && !needsServerAvoid) {
    try {
      const tr = { intensity, reports: traffic ? activeReports() : [] };
      routes = await callWorker({ waypoints, vehicle, mode, traffic: tr, alternatives: !opts.reroute, reuse: !!opts.reuse }, onProgress, signal);
      routes.forEach(r => { r.trafficSource = intensity || tr.reports.length ? 'predicted' : 'none'; });
      // Dữ liệu trực tiếp TomTom → tính lại với tốc độ thật
      if (traffic && tomtomKey && vehicle !== 'foot') {
        try {
          onProgress?.('Đang lấy dữ liệu giao thông trực tiếp…');
          const realtime = (await Promise.all(routes.slice(0, 2).map(r => liveFlowAlong(r, tomtomKey, { max: routes.length > 1 ? 10 : 16, signal })))).flat();
          if (realtime.length) {
            routes = await callWorker({ waypoints, vehicle, mode, traffic: { ...tr, realtime }, alternatives: !opts.reroute, reuse: true }, onProgress, signal);
            routes.forEach(r => { r.trafficSource = 'live'; });
          }
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          note = e.message;
        }
      }
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      console.warn('Bộ định tuyến trên máy lỗi, dùng máy chủ OSRM', e);
      note = 'Không tải được dữ liệu đường để tự tính (' + e.message + '), đã dùng máy chủ';
      routes = null;
    }
  }
  if (!routes) {
    routes = await getRoutes(waypoints, vehicle, opts);
    routes = routes.map(r => ({ ...r, engine: 'osrm', mode: 'fastest' }));
    if (traffic && vehicle !== 'foot') routes = routes.map(r => annotatePredicted(r, vehicle));
    if (mode === 'shortest') routes.sort((a, b) => a.distance - b.distance).forEach((r, i) => { r.index = i; });
  }
  routes.forEach(r => { r.jams = traffic ? jamsOnRoute(r) : []; r.note = note; });
  return routes;
}
