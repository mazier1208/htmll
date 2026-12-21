// Dữ liệu thực tế từ OpenStreetMap qua Overpass API:
// camera tốc độ, đèn tín hiệu, biển dừng/nhường đường, đường sắt, gờ giảm tốc, trạm thu phí,
// biển giới hạn tốc độ và tốc độ tối đa của từng đoạn đường.

import { SOURCES } from './config.js';
import { haversine, projectOnLine, cumulative } from './util.js';

let epIdx = 0;
export async function overpass(query, signal, timeoutMs = 25000) {
  let lastErr;
  for (let i = 0; i < SOURCES.overpass.length; i++) {
    const ep = SOURCES.overpass[(epIdx + i) % SOURCES.overpass.length];
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      signal?.addEventListener('abort', () => ctl.abort());
      const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error('Overpass ' + r.status);
      epIdx = (epIdx + i) % SOURCES.overpass.length;
      return await r.json();
    } catch (e) {
      lastErr = e;
      if (signal?.aborted) throw e;
    }
  }
  throw lastErr;
}

export function parseSpeed(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (/^VN:(urban)$/i.test(s)) return null;
  const m = /^(\d{1,3})(\s*mph)?/.exec(s);
  if (!m) return null;
  const n = +m[1];
  return m[2] ? Math.round(n * 1.609) : n;
}

// Phân loại nút OSM thành biển báo
export function classify(t) {
  if (t.highway === 'speed_camera' || t.enforcement === 'maxspeed') {
    const lim = parseSpeed(t.maxspeed);
    return { icon: 'sign-camera', prio: 0, label: 'Camera tốc độ' + (lim ? ` (${lim} km/h)` : ''), kind: 'camera', limit: lim };
  }
  if (t.man_made === 'surveillance' && (t['surveillance:zone'] === 'traffic' || t['surveillance:type'] === 'ALPR')) return { icon: 'sign-camera', prio: 0, label: 'Camera giám sát giao thông', kind: 'camera' };
  if (t.barrier === 'toll_booth') return { icon: 'sign-toll', prio: 1, label: 'Trạm thu phí' + (t.name ? ' ' + t.name : ''), kind: 'toll' };
  if (t.railway === 'level_crossing' || t.railway === 'crossing') return { icon: 'sign-rail', prio: 1, label: 'Giao nhau với đường sắt' + (t['crossing:barrier'] === 'no' || t.crossing === 'uncontrolled' ? ' không có rào chắn' : ''), kind: 'rail' };
  if (t.traffic_calming) return { icon: 'sign-bump', prio: 2, label: 'Gờ giảm tốc', kind: 'bump' };
  if (t.hazard) {
    if (/school|children/.test(t.hazard)) return { icon: 'sign-children', prio: 2, label: 'Khu vực trường học', kind: 'school' };
    if (/curve/.test(t.hazard)) return { icon: 'sign-curve', prio: 2, label: 'Đường cong nguy hiểm', kind: 'curve' };
    return { icon: 'sign-hazard', prio: 2, label: 'Cảnh báo nguy hiểm', kind: 'hazard' };
  }
  if (t.traffic_sign) {
    const ts = t.traffic_sign;
    const lim = parseSpeed(t.maxspeed) || (/(?:P\.?127|maxspeed)[^\d]*\[?(\d{2,3})/i.exec(ts)?.[1] | 0) || null;
    if (lim) return { icon: `limit-${lim}`, prio: 1, label: `Tốc độ tối đa ${lim} km/h`, kind: 'limit', limit: lim };
    if (/W\.?20[0-9]|W\.?22|hazard/i.test(ts)) return { icon: 'sign-hazard', prio: 2, label: 'Biển cảnh báo', kind: 'hazard' };
    if (/children|school|W\.?225/i.test(ts)) return { icon: 'sign-children', prio: 2, label: 'Trẻ em / trường học', kind: 'school' };
  }
  if (t.highway === 'stop') return { icon: 'sign-stop', prio: 3, label: 'Biển dừng lại (STOP)', kind: 'stop' };
  if (t.highway === 'give_way') return { icon: 'sign-giveway', prio: 3, label: 'Biển nhường đường', kind: 'giveway' };
  if (t.highway === 'traffic_signals') return { icon: 'sign-signals', prio: 4, label: 'Đèn tín hiệu giao thông', kind: 'signals' };
  if (t.highway === 'crossing') return { icon: 'sign-crossing', prio: 5, label: 'Vạch qua đường cho người đi bộ', kind: 'crossing' };
  return null;
}

// ---- Lớp biển báo theo khung nhìn ----
const cache = new Map();
let ctl;

export async function fetchSignsInView(bounds, zoom) {
  const [w, s, e, n] = bounds;
  const key = `${zoom >= 16 ? 'h' : 'l'}:${w.toFixed(3)},${s.toFixed(3)},${e.toFixed(3)},${n.toFixed(3)}`;
  if (cache.has(key)) return cache.get(key);
  ctl?.abort(); ctl = new AbortController();
  const bb = `${s},${w},${n},${e}`;
  const crossing = zoom >= 16.5 ? `node["highway"="crossing"](${bb});` : '';
  const q = `[out:json][timeout:20];(
    node["highway"~"^(speed_camera|traffic_signals|stop|give_way)$"](${bb});
    node["enforcement"="maxspeed"](${bb});
    node["man_made"="surveillance"]["surveillance:zone"="traffic"](${bb});
    node["railway"~"^(level_crossing|crossing)$"](${bb});
    node["traffic_calming"](${bb});
    node["hazard"](${bb});
    node["barrier"="toll_booth"](${bb});
    node["traffic_sign"](${bb});
    ${crossing}
  );out body 1500;`;
  const j = await overpass(q, ctl.signal);
  const features = [];
  for (const el of j.elements) {
    const c = classify(el.tags || {});
    if (!c) continue;
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [el.lon, el.lat] }, properties: { ...c, id: el.id, tags: JSON.stringify(el.tags) } });
  }
  const fc = { type: 'FeatureCollection', features };
  cache.set(key, fc);
  if (cache.size > 40) cache.delete(cache.keys().next().value);
  return fc;
}

const slCache = new Map();
let slCtl;
export async function fetchSpeedLimitsInView(bounds) {
  const [w, s, e, n] = bounds;
  const key = `${w.toFixed(3)},${s.toFixed(3)},${e.toFixed(3)},${n.toFixed(3)}`;
  if (slCache.has(key)) return slCache.get(key);
  slCtl?.abort(); slCtl = new AbortController();
  const q = `[out:json][timeout:20];way["highway"]["maxspeed"](${s},${w},${n},${e});out tags geom 600;`;
  const j = await overpass(q, slCtl.signal);
  const features = [];
  for (const el of j.elements) {
    const lim = parseSpeed(el.tags.maxspeed);
    if (!lim || !el.geometry) continue;
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: el.geometry.map(g => [g.lon, g.lat]) }, properties: { limit: lim, name: el.tags.name || '' } });
  }
  const fc = { type: 'FeatureCollection', features };
  slCache.set(key, fc);
  if (slCache.size > 30) slCache.delete(slCache.keys().next().value);
  return fc;
}

// ---- Cảnh báo dọc lộ trình ----
function decimate(coords, step) {
  const out = [coords[0]];
  let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    acc += haversine(coords[i - 1], coords[i]);
    if (acc >= step) { out.push(coords[i]); acc = 0; }
  }
  out.push(coords[coords.length - 1]);
  return out;
}

export async function fetchRouteHazards(coords, cum) {
  const total = cum[cum.length - 1];
  if (total > 400000) return []; // tuyến quá dài: bỏ qua để tránh quá tải máy chủ
  const pts = decimate(coords, Math.max(40, total / 450));
  const line = pts.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(',');
  const a = `(around:45,${line})`;
  const q = `[out:json][timeout:30];(
    node["highway"="speed_camera"]${a};
    node["enforcement"="maxspeed"]${a};
    node["man_made"="surveillance"]["surveillance:zone"="traffic"]${a};
    node["railway"~"^(level_crossing|crossing)$"]${a};
    node["barrier"="toll_booth"]${a};
    node["traffic_calming"]${a};
    node["hazard"]${a};
    node["traffic_sign"]${a};
  );out body;`;
  const j = await overpass(q);
  const res = [];
  for (const el of j.elements) {
    const c = classify(el.tags || {});
    if (!c) continue;
    const pr = projectOnLine([el.lon, el.lat], coords, cum);
    if (pr.dist > 35) continue;
    res.push({ ...c, lngLat: [el.lon, el.lat], along: pr.along, id: el.id });
  }
  res.sort((x, y) => x.along - y.along);
  return res;
}

export { cumulative };
