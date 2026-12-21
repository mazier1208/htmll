// Bộ định tuyến VNav chạy trong Web Worker (không làm giật giao diện).
// 1. Tải mạng lưới đường thực tế từ OpenStreetMap (Overpass) trong một "hành lang" quanh điểm đi – điểm đến
// 2. Dựng đồ thị có hướng theo luật của từng phương tiện (một chiều, cấm đường, cấm rẽ)
// 3. Tìm đường bằng A* trên đồ thị cạnh (edge-based) để xử lý cấm rẽ và chi phí rẽ trái/phải/quay đầu
// 4. Sinh tuyến thay thế bằng phương pháp phạt cạnh, sinh hướng dẫn rẽ tiếng Việt

import { PROFILES, MAJOR, MID } from './profiles.js';
import { predictedFactor, levelOf, PointGrid } from './traffic-model.js';
import { overpass, parseSpeed } from '../overpass.js';
import { instruction } from '../routing.js';

const RAD = Math.PI / 180;
function dist(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * RAD, dLon = (lon2 - lon1) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 12742017.6 * Math.asin(Math.min(1, Math.sqrt(s)));
}
function brg(lon1, lat1, lon2, lat2) {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
const turnAngle = (bin, bout) => ((bout - bin + 540) % 360) - 180; // >0 rẽ phải, <0 rẽ trái

// ------------------------------------------------------------------
//  Tải dữ liệu đường
// ------------------------------------------------------------------
function buildQuery(waypoints, vehicle) {
  let total = 0;
  for (let i = 1; i < waypoints.length; i++) total += dist(...waypoints[i - 1], ...waypoints[i]);
  const line = waypoints.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(',');
  const R = Math.round(Math.min(15000, Math.max(1200, total * 0.3)));
  let corridor;
  const ferry = `way["route"="ferry"](around:${R},${line});`;
  if (vehicle === 'foot') corridor = `way["highway"](around:${R},${line});`;
  else if (vehicle === 'bike') corridor = `way["highway"~"^(${MID}|cycleway|path|track|service)$"](around:${R},${line});`;
  else if (total <= 7000) corridor = `way["highway"~"^(${MID}|service)$"](around:${R},${line});`;
  else if (total <= 30000) corridor = `way["highway"~"^(${MID})$"](around:${Math.min(R, 4000)},${line});way["highway"~"^(${MAJOR})$"](around:${R},${line});`;
  else corridor = `way["highway"~"^(${MAJOR})$"](around:${R},${line});`;
  const rd = vehicle === 'foot' ? 1500 : 1300;
  const near = waypoints.map(p => `way["highway"](around:${rd},${p[1].toFixed(5)},${p[0].toFixed(5)});`).join('');
  return {
    total,
    q: `[out:json][timeout:90][maxsize:268435456];(${corridor}${ferry}${near})->.w;.w out body geom qt;node(w.w)[~"^(highway|barrier)$"~"^(traffic_signals|toll_booth)$"];out body qt;rel(bw.w)["type"="restriction"];out body qt;`
  };
}

// ------------------------------------------------------------------
//  Phà, đường thu phí
// ------------------------------------------------------------------
const NOPE = new Set(['no', 'private']);
function ferryAccess(t, vehicle) {
  if (vehicle === 'foot') return !NOPE.has(t.foot);
  if (vehicle === 'bike') return !NOPE.has(t.bicycle);
  if (NOPE.has(t.motor_vehicle)) return false;
  if (vehicle === 'motorbike') return !NOPE.has(t.motorcycle);
  return !NOPE.has(t.motorcar);
}
// Thời gian đi phà: theo thẻ duration nếu có, không thì ~12 km/h
function parseDuration(v) {
  if (!v) return null;
  let m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(v);
  if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0));
  m = /^P(?:T)?(?:(\d+)H)?(?:(\d+)M)?$/i.exec(v);
  if (m && (m[1] || m[2])) return (+(m[1] || 0)) * 3600 + (+(m[2] || 0)) * 60;
  if (/^\d+$/.test(v)) return +v * 60; // số phút
  return null;
}
function ferryInfo(el, t) {
  let len = 0;
  for (let k = 1; k < el.geometry.length; k++) {
    const a = el.geometry[k - 1], b = el.geometry[k];
    if (a && b) len += dist(a.lon, a.lat, b.lon, b.lat);
  }
  const dur = parseDuration(t.duration);
  const speed = dur && len ? Math.min(40, Math.max(3, (len / dur) * 3.6)) : 12;
  return { speed };
}
const FERRY_WAIT = 600; // chờ phà + lên/xuống phà ~10 phút
// Đường thu phí theo phương tiện. Ở VN xe máy, xe đạp, người đi bộ không phải trả phí BOT.
function wayToll(t, vehicle) {
  if (vehicle === 'foot' || vehicle === 'bike') return false;
  if (vehicle === 'motorbike') return t['toll:motorcycle'] === 'yes';
  if (t['toll:motorcar'] === 'no') return false;
  return t.toll === 'yes' || t['toll:motorcar'] === 'yes';
}
function boothCharges(t, vehicle) {
  if (vehicle === 'foot' || vehicle === 'bike') return false;
  if (vehicle === 'motorbike') return t['toll:motorcycle'] === 'yes' || t['fee:motorcycle'] === 'yes';
  return t['toll:motorcar'] !== 'no' && t.fee !== 'no';
}

// ------------------------------------------------------------------
//  Đồ thị
// ------------------------------------------------------------------
class Graph {
  constructor(json, vehicle) {
    const P = PROFILES[vehicle];
    this.vehicle = vehicle;
    const idx = new Map();
    const lon = [], lat = [];
    const node = (id, g) => {
      let i = idx.get(id);
      if (i === undefined) { i = lon.length; idx.set(id, i); lon.push(g.lon); lat.push(g.lat); }
      return i;
    };
    const signals = new Set(), booths = new Set();
    const restr = [];
    const ways = [];
    const aFrom = [], aTo = [], aWay = [], aLen = [], aTime = [];
    const nodeWays = [];

    for (const el of json.elements) {
      if (el.type === 'node') {
        const nt = el.tags || {};
        if (nt.barrier === 'toll_booth') { if (boothCharges(nt, vehicle)) booths.add(el.id); }
        else signals.add(el.id); // đèn tín hiệu (cũng nhận dữ liệu cũ không có thẻ)
        continue;
      }
      if (el.type === 'relation') { restr.push(el); continue; }
      if (el.type !== 'way' || !el.geometry || !el.nodes) continue;
      const t = el.tags || {};
      const isFerry = t.route === 'ferry' && !t.highway;
      if (isFerry ? !ferryAccess(t, vehicle) : !P.access(t)) continue;
      const fl = isFerry ? ferryInfo(el, t) : null;
      const speed = isFerry ? fl.speed : P.speed(t);
      const ow = isFerry ? 0 : P.oneway(t);
      const w = ways.length;
      ways.push({
        id: el.id, name: t['name:vi'] || t.name || '', ref: t.ref || '', hw: isFerry ? 'ferry' : t.highway,
        round: t.junction === 'roundabout' || t.junction === 'circular',
        maxspeed: parseSpeed(t.maxspeed) || null, toll: wayToll(t, vehicle), ferry: isFerry, speed
      });
      let prev = -1;
      for (let k = 0; k < el.nodes.length; k++) {
        const g = el.geometry[k];
        if (!g) { prev = -1; continue; }
        const n = node(el.nodes[k], g);
        nodeWays[n] = (nodeWays[n] || 0) + (k === 0 || k === el.nodes.length - 1 ? 1 : 2);
        if (prev >= 0 && prev !== n) {
          const len = dist(lon[prev], lat[prev], lon[n], lat[n]);
          const time = len / (speed / 3.6);
          if (ow >= 0) { aFrom.push(prev); aTo.push(n); aWay.push(w); aLen.push(len); aTime.push(time); }
          if (ow <= 0) { aFrom.push(n); aTo.push(prev); aWay.push(w); aLen.push(len); aTime.push(time); }
        }
        prev = n;
      }
    }
    this.idx = idx; this.lon = lon; this.lat = lat; this.ways = ways;
    const A = aFrom.length;
    this.from = Int32Array.from(aFrom); this.to = Int32Array.from(aTo); this.way = Int32Array.from(aWay);
    this.len = Float64Array.from(aLen); this.time = Float64Array.from(aTime);
    this.factor = new Float32Array(A).fill(1);
    this.bear = new Float32Array(A);
    for (let a = 0; a < A; a++) this.bear[a] = brg(lon[this.from[a]], lat[this.from[a]], lon[this.to[a]], lat[this.to[a]]);
    // Danh sách cạnh đi ra (CSR)
    const N = lon.length;
    const deg = new Int32Array(N + 1);
    for (let a = 0; a < A; a++) deg[this.from[a] + 1]++;
    for (let i = 0; i < N; i++) deg[i + 1] += deg[i];
    this.outStart = deg;
    this.outList = new Int32Array(A);
    const fill = deg.slice(0, N);
    for (let a = 0; a < A; a++) this.outList[fill[this.from[a]]++] = a;
    // Bậc nút (số đầu đường gặp nhau) để biết đâu là giao lộ
    this.nodeDeg = Int32Array.from({ length: N }, (_, i) => nodeWays[i] || 0);
    this.signal = new Uint8Array(N);
    for (const id of signals) { const i = idx.get(id); if (i !== undefined) this.signal[i] = 1; }
    this.booth = new Uint8Array(N);
    for (const id of booths) { const i = idx.get(id); if (i !== undefined) this.booth[i] = 1; }
    // Thuộc tính từng cạnh để tránh: 1 = đường thu phí, 2 = phà, 4 = cao tốc
    this.kind = new Uint8Array(A);
    for (let a = 0; a < A; a++) {
      const wy = ways[this.way[a]];
      this.kind[a] = (wy.toll ? 1 : 0) | (wy.ferry ? 2 : 0) | (/^motorway/.test(wy.hw || '') ? 4 : 0);
    }
    // Cấm rẽ: from-way, via-node, to-way
    const wayIdx = new Map(ways.map((w, i) => [w.id, i]));
    this.restrict = new Map();
    for (const r of restr) {
      const t = r.tags || {};
      const val = (vehicle === 'car' && t['restriction:motorcar']) || (vehicle === 'motorbike' && t['restriction:motorcycle']) || t.restriction;
      if (!val || vehicle === 'foot') continue;
      const ex = (t.except || '').split(';');
      if ((vehicle === 'motorbike' && (ex.includes('motorcycle') || ex.includes('moped'))) || (vehicle === 'bike' && ex.includes('bicycle')) || (vehicle === 'car' && ex.includes('motorcar'))) continue;
      const f = r.members.find(m => m.role === 'from' && m.type === 'way');
      const v = r.members.find(m => m.role === 'via' && m.type === 'node');
      const to = r.members.filter(m => m.role === 'to' && m.type === 'way');
      if (!f || !v || !to.length) continue;
      const fw = wayIdx.get(f.ref), vn = idx.get(v.ref);
      if (fw === undefined || vn === undefined) continue;
      const key = fw * 1e7 + vn;
      const rule = this.restrict.get(key) || { no: new Set(), only: null };
      for (const m of to) {
        const tw = wayIdx.get(m.ref);
        if (tw === undefined) continue;
        if (val.startsWith('only_')) rule.only = tw; else if (val.startsWith('no_')) rule.no.add(tw);
      }
      this.restrict.set(key, rule);
    }
    // Lưới tìm cạnh gần nhất
    this.grid = new Map();
    this.cell = 0.002;
    for (let a = 0; a < A; a++) {
      const f = this.from[a], t = this.to[a];
      if (a > 0 && this.from[a - 1] === t && this.to[a - 1] === f) continue; // cặp hai chiều: chỉ cần một
      if (ways[this.way[a]].ferry) continue; // không đặt điểm đi/đến xuống giữa sông
      const x0 = Math.floor(Math.min(lon[f], lon[t]) / this.cell), x1 = Math.floor(Math.max(lon[f], lon[t]) / this.cell);
      const y0 = Math.floor(Math.min(lat[f], lat[t]) / this.cell), y1 = Math.floor(Math.max(lat[f], lat[t]) / this.cell);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const k = x * 100000 + y;
        let l = this.grid.get(k); if (!l) this.grid.set(k, l = []); l.push(a);
      }
    }
  }

  // Áp hệ số giao thông: dự báo + trực tiếp + báo cáo
  applyTraffic({ intensity, realtime, reports }) {
    const rtGrid = new PointGrid(), repGrid = new PointGrid();
    for (const s of realtime || []) for (const c of s.coords) rtGrid.add(c[0], c[1], s);
    for (const r of reports || []) repGrid.add(r.lngLat[0], r.lngLat[1], r);
    const { lon, lat } = this;
    for (let a = 0; a < this.from.length; a++) {
      const f = this.from[a], t = this.to[a];
      const mx = (lon[f] + lon[t]) / 2, my = (lat[f] + lat[t]) / 2;
      const w = this.ways[this.way[a]];
      let fac = intensity ? predictedFactor(w.hw, mx, my, this.vehicle, intensity) : 1;
      const rt = realtime?.length ? rtGrid.near(mx, my, 25) : null;
      if (rt) fac = rt.closure ? 0.02 : Math.max(0.08, Math.min(1, rt.ratio));
      const rep = reports?.length ? repGrid.near(mx, my, 60) : null;
      if (rep && (rep.bearing == null || Math.abs(turnAngle(rep.bearing, this.bear[a])) < 60)) fac = Math.min(fac, rep.factor ?? 0.25);
      if (this.vehicle === 'foot') fac = 1;
      this.factor[a] = Number.isFinite(fac) && fac > 0 ? fac : 1;
    }
  }

  snap(p) {
    const cx = Math.floor(p[0] / this.cell), cy = Math.floor(p[1] / this.cell);
    let best = null;
    const kx = Math.cos(p[1] * RAD) * 111320, ky = 110540;
    for (let r = 0; r <= 3 && !best; r++) {
      for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) {
        if (r && Math.abs(x - cx) !== r && Math.abs(y - cy) !== r) continue;
        for (const a of this.grid.get(x * 100000 + y) || []) {
          const f = this.from[a], t = this.to[a];
          const ax = (this.lon[f] - p[0]) * kx, ay = (this.lat[f] - p[1]) * ky;
          const bx = (this.lon[t] - p[0]) * kx, by = (this.lat[t] - p[1]) * ky;
          const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
          const tt = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
          const d = Math.hypot(ax + dx * tt, ay + dy * tt);
          // Điểm nằm đúng giao lộ (cách đều nhiều đường): ưu tiên đường thường hơn đường thu phí/phà/cao tốc
          if (!best || d < best.d - 0.5 || (d <= best.d + 0.5 && !this.kind[a] && this.kind[best.a])) best = { a, t: tt, d };
        }
      }
    }
    if (!best) return null;
    const f = this.from[best.a], t = this.to[best.a];
    best.point = [this.lon[f] + (this.lon[t] - this.lon[f]) * best.t, this.lat[f] + (this.lat[t] - this.lat[f]) * best.t];
    // Cạnh ngược chiều (nếu đường hai chiều)
    best.rev = -1;
    for (let k = this.outStart[t]; k < this.outStart[t + 1]; k++) { const b = this.outList[k]; if (this.to[b] === f && this.way[b] === this.way[best.a]) { best.rev = b; break; } }
    return best;
  }
}

// ------------------------------------------------------------------
//  Hàng đợi ưu tiên (binary heap)
// ------------------------------------------------------------------
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = v[0], topK = k[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      while (true) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    this.lastKey = topK;
    return top;
  }
}

// ------------------------------------------------------------------
//  A* trên đồ thị cạnh
// ------------------------------------------------------------------
function arcCost(G, a, mode, penalty) {
  const base = mode === 'shortest' ? G.len[a] : G.time[a] / G.factor[a];
  return penalty ? base * (penalty.get(a) || 1) : base;
}

function transCost(G, a, b, mode, P) {
  // Chi phí chuyển từ cạnh a sang cạnh b tại nút G.to[a]
  const v = G.to[a];
  if (mode === 'shortest') return G.to[b] === G.from[a] ? 30 : 0;
  let c = 0;
  if (G.signal[v]) c += P.turnPenalty.signal;
  if (G.nodeDeg[v] > 2) {
    const ang = turnAngle(G.bear[a], G.bear[b]);
    if (Math.abs(ang) > 150) c += P.turnPenalty.uturn;
    else if (ang < -45) c += P.turnPenalty.left;
    else if (ang > 45) c += P.turnPenalty.right;
  }
  if (G.to[b] === G.from[a]) c += P.turnPenalty.uturn;
  if ((G.kind[b] & 2) && !(G.kind[a] & 2)) c += FERRY_WAIT;
  return c;
}

// Chi phí "né tránh" (chỉ dùng để chọn tuyến, không cộng vào thời gian đi thật).
// Là chi phí mềm: nếu không có cách nào khác (ví dụ ra đảo chỉ có phà) vẫn tìm được đường và báo cho người dùng.
const AVOID_COST = { fastest: 3600, shortest: 60000 };
function avoidCost(G, a, b, mode, avoid, ka = G.kind[a]) {
  if (!avoid) return 0;
  const kb = G.kind[b];
  let c = 0;
  if (avoid & 1) { if ((kb & 1) && !(ka & 1)) c++; if (G.booth[G.to[a]]) c++; }
  if ((avoid & 2) && (kb & 2) && !(ka & 2)) c++;
  if ((avoid & 4) && (kb & 4) && !(ka & 4)) c++;
  return c * AVOID_COST[mode];
}

function allowed(G, a, b) {
  const v = G.to[a];
  if (G.to[b] === G.from[a] && G.way[a] === G.way[b]) {
    // Quay đầu: chỉ khi ngõ cụt
    if (G.outStart[v + 1] - G.outStart[v] > 1) return false;
  }
  const r = G.restrict.size ? G.restrict.get(G.way[a] * 1e7 + v) : null;
  if (r) {
    if (r.only != null && G.way[b] !== r.only) return false;
    if (r.no.has(G.way[b])) return false;
  }
  return true;
}

function astar(G, s, e, mode, penalty, vehicle, avoid = 0) {
  const P = PROFILES[vehicle];
  const A = G.from.length;
  const g = new Float64Array(A).fill(Infinity);
  const parent = new Int32Array(A).fill(-2);
  const closed = new Uint8Array(A);
  const heap = new Heap();
  const tgt = e.point;
  const vmax = mode === 'shortest' ? 1 : P.maxSpeed / 3.6;
  const h = n => dist(G.lon[n], G.lat[n], tgt[0], tgt[1]) / vmax;

  // Điểm xuất phát nằm giữa cạnh s.a (tỉ lệ s.t)
  const starts = [[s.a, 1 - s.t], [s.rev, s.t]];
  // Cạnh xuất phát dài 0 m (điểm đi nằm đúng giao lộ) không tính là "đang ở trên" đường thu phí/phà
  const zeroStart = new Set();
  for (const [a, frac] of starts) {
    if (a < 0) continue;
    const c = arcCost(G, a, mode, penalty) * frac;
    g[a] = c; parent[a] = -1;
    if (frac < 0.001) zeroStart.add(a);
    heap.push(c + h(G.to[a]), a);
  }
  // Đích nằm giữa cạnh e.a
  const goals = new Map();
  goals.set(e.a, e.t);
  if (e.rev >= 0) goals.set(e.rev, 1 - e.t);

  let best = Infinity, bestArc = -1, bestFrac = 0, parentGoal = -1;
  // Cùng cạnh, đúng chiều
  for (const [a, frac] of starts) {
    if (a < 0 || !goals.has(a)) continue;
    const fs = 1 - frac, fe = goals.get(a);
    if (fe >= fs) { const c = arcCost(G, a, mode, penalty) * (fe - fs); if (c < best) { best = c; bestArc = a; bestFrac = -1; } }
  }

  let iter = 0;
  while (heap.size) {
    const a = heap.pop();
    if (heap.lastKey >= best) break;
    if (closed[a]) continue;
    closed[a] = 1;
    if (++iter > 3e6) break;
    const v = G.to[a];
    for (let k = G.outStart[v]; k < G.outStart[v + 1]; k++) {
      const b = G.outList[k];
      if (closed[b] || !allowed(G, a, b)) continue;
      const tr = g[a] + transCost(G, a, b, mode, P);
      const av = avoidCost(G, a, b, mode, avoid, zeroStart.has(a) ? 0 : G.kind[a]);
      const tc = tr + av;
      if (goals.has(b)) {
        // Đích nằm đúng đầu cạnh (0 m) → không tính là đi vào đường cần tránh
        const fr = goals.get(b);
        const c = (fr < 0.001 ? tr : tc) + arcCost(G, b, mode, penalty) * fr;
        if (c < best) { best = c; bestArc = b; bestFrac = goals.get(b); parentGoal = a; }
      }
      const nc = tc + arcCost(G, b, mode, penalty);
      if (nc < g[b]) { g[b] = nc; parent[b] = a; heap.push(nc + h(G.to[b]), b); }
    }
  }
  if (bestArc < 0) return null;
  // Truy vết
  const arcs = [];
  if (bestFrac === -1) return { arcs: [bestArc], sameArc: true, cost: best };
  arcs.push(bestArc);
  let cur = parentGoal;
  while (cur >= 0) { arcs.push(cur); cur = parent[cur]; }
  arcs.reverse();
  return { arcs, cost: best };
}

// ------------------------------------------------------------------
//  Dựng kết quả tuyến
// ------------------------------------------------------------------
function buildLeg(G, s, e, res) {
  const { arcs } = res;
  const coords = [s.point];
  const segArc = []; // cạnh tương ứng với mỗi đoạn trong coords
  if (res.sameArc) {
    coords.push(e.point); segArc.push(arcs[0]);
  } else {
    for (let i = 0; i < arcs.length - 1; i++) {
      const v = G.to[arcs[i]];
      coords.push([G.lon[v], G.lat[v]]); segArc.push(arcs[i]);
    }
    coords.push(e.point); segArc.push(arcs[arcs.length - 1]);
  }
  // Bỏ đoạn dài 0 ở đầu/cuối (điểm bám đúng vào giao lộ) để không sinh lệnh rẽ ảo
  const zero = (i, j) => dist(coords[i][0], coords[i][1], coords[j][0], coords[j][1]) < 0.5;
  while (segArc.length > 1 && zero(0, 1)) { coords.shift(); segArc.shift(); }
  while (segArc.length > 1 && zero(coords.length - 2, coords.length - 1)) { coords.pop(); segArc.pop(); }
  return { coords, segArc };
}

function maneuvers(G, coords, segArc, legEnds) {
  // Sinh các bước theo định dạng giống OSRM, rồi dùng instruction() để ra câu tiếng Việt
  const steps = [];
  const W = i => G.ways[G.way[segArc[i]]];
  const nameOf = w => w.name || w.ref || '';
  const segLen = i => dist(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
  const bearOf = i => brg(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
  const push = (type, modifier, i, extra = {}) => {
    const w = W(Math.min(i, segArc.length - 1));
    steps.push({ i, maneuver: { type, modifier, location: coords[i], bearing_after: i < segArc.length ? bearOf(i) : 0, ...extra }, name: w.name, ref: w.ref });
  };
  push('depart', undefined, 0);
  let i = 1;
  while (i < segArc.length) {
    const a = segArc[i - 1], b = segArc[i];
    const v = G.to[a];
    const wa = W(i - 1), wb = W(i);
    if (legEnds.has(i)) { push('arrive', undefined, i); push('depart', undefined, i); i++; continue; }
    if (wb.ferry && !wa.ferry) {
      push('ferry', 'straight', i);
      steps[steps.length - 1].text = `Lên phà${wb.name ? ' ' + wb.name : ''}`;
      i++; continue;
    }
    if (wa.ferry && !wb.ferry) {
      push('depart', 'straight', i);
      steps[steps.length - 1].text = `Rời phà, đi tiếp${nameOf(wb) ? ' trên ' + nameOf(wb) : ''}`;
      i++; continue;
    }
    const ang = turnAngle(bearOf(i - 1), bearOf(i));
    const inter = G.nodeDeg[v] > 2;
    const nameChange = nameOf(wa) !== nameOf(wb);
    // Vào vòng xuyến
    if (wb.round && !wa.round) {
      let exit = 0, j = i;
      while (j < segArc.length && W(j).round) { if (j > i && G.nodeDeg[G.from[segArc[j]]] > 2) exit++; j++; }
      exit++;
      push('roundabout', undefined, i, { exit });
      // tên đường sau vòng xuyến
      if (j < segArc.length) { steps[steps.length - 1].name = W(j).name; steps[steps.length - 1].ref = W(j).ref; }
      i = j; continue;
    }
    if (!inter && !nameChange) { i++; continue; }
    const abs = Math.abs(ang);
    let mod = abs < 25 ? 'straight' : abs < 60 ? 'slight' : abs < 140 ? '' : abs < 170 ? 'sharp' : 'uturn';
    if (mod !== 'straight' && mod !== 'uturn') mod = `${mod ? mod + ' ' : ''}${ang < 0 ? 'left' : 'right'}`;
    const isLink = w => /_link$/.test(w.hw);
    let type = null;
    if (isLink(wb) && !isLink(wa)) type = /motorway|trunk/.test(wa.hw) ? 'off ramp' : 'on ramp';
    else if (isLink(wa) && !isLink(wb) && /motorway|trunk/.test(wb.hw)) type = 'merge';
    else if (mod === 'straight') { if (nameChange && (wb.name || wb.ref)) type = 'new name'; }
    else if (inter || abs > 60) {
      // còn lối đi thẳng không? nếu không → "cuối đường"
      let straight = false, alt = 0;
      for (let k = G.outStart[v]; k < G.outStart[v + 1]; k++) {
        const c = G.outList[k];
        if (G.to[c] === G.from[a]) continue;
        const an = turnAngle(G.bear[a], G.bear[c]);
        if (Math.abs(an) < 30 && c !== b) straight = true;
        if (Math.abs(an) < 50) alt++;
      }
      if (abs < 50 && alt >= 2) type = 'fork';
      else type = straight || abs < 60 ? 'turn' : 'end of road';
      if (type === 'end of road' && abs < 60) type = 'turn';
    }
    if (type) push(type, mod === 'straight' ? 'straight' : mod, i);
    i++;
  }
  push('arrive', undefined, coords.length - 1);
  return steps;
}

function usesKind(G, arcs, bit) {
  for (let i = 0; i < arcs.length; i++) {
    if (G.kind[arcs[i]] & bit) return true;
    if (bit === 1 && i > 0 && G.booth[G.from[arcs[i]]]) return true;
  }
  return false;
}

function countBooths(G, segArc) {
  let n = 0;
  for (let i = 1; i < segArc.length; i++) if (G.booth[G.from[segArc[i]]]) n++;
  return n;
}

function finishRoute(G, legs, vehicle, mode, index, intensity) {
  const coords = [], segArc = [], legEnds = new Set();
  for (const L of legs) {
    if (coords.length) { legEnds.add(segArc.length); coords.pop(); }
    coords.push(...L.coords); segArc.push(...L.segArc);
  }
  const cum = [0];
  const segDur = [], segFree = [], maxspeed = [], congestion = [];
  let duration = 0, free = 0;
  const flags = { toll: false, motorway: false, ferry: false };
  const roadLen = {};
  for (let i = 0; i < segArc.length; i++) {
    const a = segArc[i];
    const d = dist(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
    cum.push(cum[i] + d);
    const w = G.ways[G.way[a]];
    const sp = w.speed / 3.6;
    const ff = d / sp, td = ff / G.factor[a];
    segFree.push(ff); segDur.push(td); free += ff; duration += td;
    maxspeed.push(w.maxspeed);
    congestion.push(levelOf(G.factor[a]));
    if (w.toll || (i > 0 && G.booth[G.from[a]])) flags.toll = true;
    if (/^motorway/.test(w.hw || '')) flags.motorway = true;
    if (w.ferry) flags.ferry = true;
    const nm = w.name || w.ref;
    if (nm) roadLen[nm] = (roadLen[nm] || 0) + d;
  }
  // Phạt thời gian ở giao lộ, đèn tín hiệu
  const P = PROFILES[vehicle];
  for (let i = 1; i < segArc.length; i++) {
    const extra = transCost(G, segArc[i - 1], segArc[i], 'fastest', P);
    duration += extra; free += extra; segDur[i] += extra; segFree[i] += extra;
  }
  const raw = maneuvers(G, coords, segArc, legEnds);
  const steps = raw.map((s, k) => {
    const next = raw[k + 1];
    const startI = s.i, endI = next ? next.i : coords.length - 1;
    let dur = 0; for (let j = startI; j < endI; j++) dur += segDur[j];
    return {
      text: s.text || instruction(s), type: s.maneuver.type, modifier: s.maneuver.modifier, exit: s.maneuver.exit,
      name: s.name || s.ref || '', distance: cum[endI] - cum[startI], duration: dur,
      location: s.maneuver.location, along: cum[startI], lanes: null
    };
  });
  const via = Object.entries(roadLen).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);
  return {
    index, vehicle, mode, engine: 'vnav', coords, cum, distance: cum[cum.length - 1], duration, freeDuration: free,
    steps, maxspeed, congestion, segDur, segFree, flags, via, excluded: vehicle === 'motorbike' ? ['motorway'] : [],
    tollBooths: countBooths(G, segArc),
    trafficIntensity: intensity, arcs: segArc
  };
}

// ------------------------------------------------------------------
//  Điều phối
// ------------------------------------------------------------------
let cache = null; // { key, G, bbox }

async function getGraph(waypoints, vehicle, reuse) {
  if (reuse && cache && cache.vehicle === vehicle) {
    const ok = waypoints.every(p => { const s = cache.G.snap(p); return s && s.d < 150; });
    if (ok) return cache.G;
  }
  const { q, total } = buildQuery(waypoints, vehicle);
  post({ type: 'progress', text: `Đang tải mạng lưới đường (${(total / 1000).toFixed(1)} km)…` });
  const json = await overpass(q);
  post({ type: 'progress', text: `Đang dựng đồ thị (${json.elements.length.toLocaleString('vi-VN')} đối tượng)…` });
  const G = new Graph(json, vehicle);
  cache = { G, vehicle };
  return G;
}

let reqId = 0;
const post = m => self.postMessage({ ...m, id: reqId });

async function route(msg) {
  const { waypoints, vehicle, mode = 'fastest', traffic = {}, alternatives = true, reuse = false, avoid: av = {} } = msg;
  // Bit: 1 = tránh thu phí, 2 = tránh phà, 4 = tránh cao tốc (ô tô; xe máy đã bị cấm hẳn)
  const avoid = (av.toll && (vehicle === 'car' || vehicle === 'motorbike') ? 1 : 0) | (av.ferry ? 2 : 0) | (av.motorway && vehicle === 'car' ? 4 : 0);
  const G = await getGraph(waypoints, vehicle, reuse);
  G.applyTraffic(traffic);
  const snaps = waypoints.map(p => G.snap(p));
  snaps.forEach((s, i) => { if (!s || s.d > 1500) throw new Error(i === 0 ? 'Điểm xuất phát quá xa đường đi được' : 'Điểm đến quá xa đường đi được'); });
  post({ type: 'progress', text: 'Đang tìm đường (A*)…' });

  const t0 = performance.now();
  const solve = penalty => {
    const legs = [];
    let cost = 0;
    for (let i = 1; i < snaps.length; i++) {
      const r = astar(G, snaps[i - 1], snaps[i], mode, penalty, vehicle, avoid);
      if (!r) return null;
      cost += r.cost;
      legs.push({ ...buildLeg(G, snaps[i - 1], snaps[i], r), arcs: r.arcs });
    }
    return { legs, cost };
  };
  const best = solve(null);
  if (!best) throw new Error('Không tìm thấy đường đi phù hợp cho phương tiện này');
  const routes = [finishRoute(G, best.legs, vehicle, mode, 0, traffic.intensity)];

  // Tuyến thay thế: phạt các cạnh đã dùng rồi tìm lại
  if (alternatives && snaps.length === 2 && vehicle !== 'foot') {
    const penalty = new Map();
    const usedSets = [new Set(best.legs[0].arcs)];
    for (let k = 0; k < 4 && routes.length < 3; k++) {
      for (const s of usedSets) for (const a of s) penalty.set(a, (penalty.get(a) || 1) * 1.5);
      const alt = solve(penalty);
      if (!alt) break;
      const set = new Set(alt.legs[0].arcs);
      const r = finishRoute(G, alt.legs, vehicle, mode, routes.length, traffic.intensity);
      // Đủ khác biệt và không quá dài
      let shared = 0;
      for (let i = 0; i < r.arcs.length; i++) if (usedSets.some(s => s.has(r.arcs[i]))) shared += r.cum[i + 1] - r.cum[i];
      const cmp = mode === 'shortest' ? r.distance / routes[0].distance : r.duration / routes[0].duration;
      usedSets.push(set);
      // Tuyến thay thế không được đi qua thứ người dùng muốn tránh nếu tuyến chính đã tránh được
      const breaks = [1, 2, 4].some(bit => (avoid & bit) && usesKind(G, r.arcs, bit) && !usesKind(G, best.legs.flatMap(l => l.arcs), bit));
      if (shared / r.distance < 0.75 && cmp < 1.45 && !breaks) routes.push(r);
    }
  }
  routes.sort((a, b) => mode === 'shortest' ? a.distance - b.distance : a.duration - b.duration);
  // Ghi lại: đã tránh được gì, gì không tránh được (không có đường khác)
  const want = [['toll', 1], ['ferry', 2], ['motorway', 4]].filter(([, bit]) => avoid & bit).map(([k]) => k);
  routes.forEach(r => {
    r.avoidFailed = want.filter(k => r.flags[k]);
    r.excluded = [...new Set([...r.excluded, ...want.filter(k => !r.flags[k])])];
  });
  routes.forEach((r, i) => { r.index = i; r.computeMs = Math.round(performance.now() - t0); r.graphSize = { nodes: G.lon.length, arcs: G.from.length }; delete r.arcs; });
  return routes;
}

self.onmessage = async e => {
  const msg = e.data;
  reqId = msg.id;
  try {
    if (msg.type === 'route') post({ type: 'result', routes: await route(msg) });
  } catch (err) {
    post({ type: 'error', message: err.message || String(err) });
  }
};
