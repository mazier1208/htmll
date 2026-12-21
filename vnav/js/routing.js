// Định tuyến (OSRM) + hướng dẫn rẽ bằng tiếng Việt + giới hạn tốc độ dọc tuyến

import { SOURCES } from './config.js';
import { fetchJSON, cumulative, projectOnLine } from './util.js';
import { parseSpeed } from './overpass.js';

const DIR = {
  left: 'Rẽ trái', right: 'Rẽ phải', 'slight left': 'Chếch sang trái', 'slight right': 'Chếch sang phải',
  'sharp left': 'Rẽ gắt sang trái', 'sharp right': 'Rẽ gắt sang phải', straight: 'Đi thẳng', uturn: 'Quay đầu'
};
const ORD = ['', 'thứ nhất', 'thứ hai', 'thứ ba', 'thứ tư', 'thứ năm', 'thứ sáu', 'thứ bảy', 'thứ tám', 'thứ chín'];
const COMPASS = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
const compass = b => COMPASS[Math.round(((b || 0) % 360) / 45) % 8];
const side = mod => (mod || '').includes('left') ? ' bên trái' : (mod || '').includes('right') ? ' bên phải' : '';

export const VEHICLES = {
  car: { label: 'Ô tô', icon: '🚗' },
  motorbike: { label: 'Xe máy', icon: '🛵' },
  bike: { label: 'Xe đạp', icon: '🚲' },
  foot: { label: 'Đi bộ', icon: '🚶' }
};

function roadName(step) {
  if (step.name && step.ref && !step.name.includes(step.ref)) return `${step.name} (${step.ref})`;
  return step.name || step.ref || '';
}

export function instruction(step) {
  const m = step.maneuver, t = m.type, mod = m.modifier;
  const road = roadName(step);
  const onto = road ? ` vào ${road}` : '';
  const dest = step.destinations ? step.destinations.split(',')[0].split(':').pop().trim() : '';
  switch (t) {
    case 'depart': return `Đi về hướng ${compass(m.bearing_after)}${road ? ` trên ${road}` : ''}`;
    case 'arrive': return mod === 'left' ? 'Đã đến nơi, điểm đến ở bên trái' : mod === 'right' ? 'Đã đến nơi, điểm đến ở bên phải' : 'Đã đến điểm đến';
    case 'end of road': return `Cuối đường, ${(DIR[mod] || 'rẽ').toLowerCase()}${onto}`;
    case 'continue':
      if (mod === 'uturn') return `Quay đầu${road ? ` trên ${road}` : ''}`;
      if (!mod || mod === 'straight') return `Tiếp tục đi thẳng${road ? ` trên ${road}` : ''}`;
      return `${DIR[mod]}${onto}`;
    case 'new name': return `Tiếp tục đi${road ? ` trên ${road}` : ' thẳng'}`;
    case 'merge': return `Nhập làn${side(mod)}${road ? ` vào ${road}` : ''}`;
    case 'on ramp': return `Đi vào đường dẫn${side(mod)}${road ? ` lên ${road}` : ''}${dest ? ` hướng ${dest}` : ''}`;
    case 'off ramp': return `Đi ra lối thoát${side(mod)}${dest ? ` hướng ${dest}` : road ? ` vào ${road}` : ''}`;
    case 'fork': return `Giữ${side(mod) || ' thẳng'} tại ngã ba${onto}${dest ? ` hướng ${dest}` : ''}`;
    case 'roundabout': case 'rotary': {
      const name = step.rotary_name ? ` ${step.rotary_name}` : '';
      return m.exit ? `Vào vòng xuyến${name}, đi theo lối ra ${ORD[m.exit] || 'thứ ' + m.exit}${onto}` : `Đi qua vòng xuyến${name}${onto}`;
    }
    case 'roundabout turn': return `Tại vòng xuyến, ${(DIR[mod] || 'đi tiếp').toLowerCase()}${onto}`;
    case 'exit roundabout': case 'exit rotary': return `Ra khỏi vòng xuyến${onto}`;
    case 'notification': return `Tiếp tục${road ? ` trên ${road}` : ''}`;
    default: return `${DIR[mod] || 'Tiếp tục'}${onto}`;
  }
}

function buildUrl(base, waypoints, opts) {
  const coords = waypoints.map(p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';');
  const p = new URLSearchParams({
    overview: 'full', geometries: 'geojson', steps: 'true',
    alternatives: waypoints.length === 2 ? '3' : 'false',
    continue_straight: 'default'
  });
  if (!opts.plain) p.set('annotations', 'maxspeed,distance,duration');
  if (opts.exclude?.length) p.set('exclude', opts.exclude.join(','));
  if (opts.bearing != null && waypoints.length >= 2) {
    p.set('bearings', [`${Math.round(opts.bearing)},60`, ...waypoints.slice(1).map(() => '')].join(';'));
    p.set('radiuses', waypoints.map(() => 'unlimited').join(';'));
  }
  return `${base}/${coords}?${p}`;
}

export async function getRoutes(waypoints, vehicle = 'car', opts = {}) {
  const base = SOURCES.routing[vehicle] || SOURCES.routing.car;
  const exclude = [];
  if (vehicle === 'car' || vehicle === 'motorbike') {
    if (vehicle === 'motorbike' || opts.avoidHighway) exclude.push('motorway'); // Xe máy không được đi cao tốc
    if (opts.avoidToll) exclude.push('toll');
    if (opts.avoidFerry) exclude.push('ferry');
  }
  // Máy chủ OSRM chỉ hỗ trợ một số tổ hợp "exclude": thử đủ rồi lùi dần
  const tries = [{ url: buildUrl(base, waypoints, { exclude, bearing: opts.bearing }), ex: exclude }];
  if (exclude.length > 1) exclude.forEach(x => tries.push({ url: buildUrl(base, waypoints, { exclude: [x], bearing: opts.bearing }), ex: [x] }));
  if (exclude.length) tries.push({ url: buildUrl(base, waypoints, { bearing: opts.bearing }), ex: [] });
  tries.push({ url: buildUrl(base, waypoints, { bearing: opts.bearing, plain: true }), ex: [] });
  if (vehicle === 'car' || vehicle === 'motorbike') tries.push({ url: buildUrl(SOURCES.routingFallback, waypoints, { plain: true }), ex: [] });

  let j, lastErr, usedExclude = [];
  for (let i = 0; i < tries.length; i++) {
    try {
      j = await fetchJSON(tries[i].url, { timeout: 20000, signal: opts.signal });
      if (j.code === 'Ok' && j.routes?.length) { usedExclude = tries[i].ex; break; }
      lastErr = new Error(j.message || j.code);
      j = null;
    } catch (e) {
      if (e.name === 'AbortError' && opts.signal?.aborted) throw e;
      lastErr = e;
    }
  }
  if (!j) throw lastErr || new Error('Không tìm thấy đường đi');

  return j.routes.map((r, i) => parseRoute(r, vehicle, i, usedExclude));
}

function parseRoute(r, vehicle, index, excluded) {
  const coords = r.geometry.coordinates;
  const cum = cumulative(coords);
  const total = cum[cum.length - 1] || r.distance;

  // Giới hạn tốc độ theo từng đoạn (từ thẻ maxspeed của OSM)
  const maxspeed = [], segDur = [], segDist = [];
  for (const leg of r.legs) {
    const a = leg.annotation || {};
    (a.maxspeed || []).forEach(ms => maxspeed.push(ms && !ms.unknown && !ms.none ? (ms.unit === 'mph' ? Math.round(ms.speed * 1.609) : ms.speed) : null));
    (a.duration || []).forEach(d => segDur.push(d));
    (a.distance || []).forEach(d => segDist.push(d));
  }

  // Ước tính thời gian cho xe máy: tối đa ~ 55 km/h
  let duration = r.duration;
  if (vehicle === 'motorbike' && segDur.length) {
    duration = segDur.reduce((s, d, i) => s + Math.max(d, (segDist[i] || 0) / (55 / 3.6)), 0);
  }

  const steps = [];
  const flags = { toll: false, motorway: false, ferry: false };
  let from = 0;
  const roadLen = {};
  for (const leg of r.legs) {
    for (const s of leg.steps) {
      for (const it of s.intersections || []) for (const c of it.classes || []) if (c in flags) flags[c] = true;
      const pr = projectOnLine(s.maneuver.location, coords, cum, from);
      from = pr.idx;
      const name = roadName(s);
      if (name) roadLen[name] = (roadLen[name] || 0) + s.distance;
      steps.push({
        text: instruction(s),
        type: s.maneuver.type, modifier: s.maneuver.modifier, exit: s.maneuver.exit,
        name, distance: s.distance, duration: s.duration,
        location: s.maneuver.location, along: pr.along,
        lanes: (s.intersections?.[0]?.lanes) || null
      });
    }
  }
  // Bỏ các bước "arrive" trung gian thừa giữa các chặng (giữ chặng cuối)
  const via = Object.entries(roadLen).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);

  return {
    index, vehicle, coords, cum, distance: total, duration, steps, maxspeed, flags, via, excluded,
    bbox: null
  };
}

export function speedLimitAt(route, segIdx) {
  if (!route.maxspeed.length) return null;
  const i = Math.min(Math.max(0, segIdx), route.maxspeed.length - 1);
  return route.maxspeed[i];
}

// Tạo GeoJSON các đoạn có giới hạn tốc độ để hiển thị khi xem lộ trình
export function routeSpeedFeatures(route) {
  const feats = [];
  let start = 0;
  for (let i = 1; i <= route.maxspeed.length; i++) {
    if (i === route.maxspeed.length || route.maxspeed[i] !== route.maxspeed[start]) {
      const v = route.maxspeed[start];
      if (v && route.cum[i] - route.cum[start] > 150) {
        feats.push({ type: 'Feature', properties: { limit: v }, geometry: { type: 'LineString', coordinates: route.coords.slice(start, i + 1) } });
      }
      start = i;
    }
  }
  return feats;
}

export { parseSpeed };
