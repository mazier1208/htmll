// Bộ dẫn đường: bám theo GPS (hoặc chạy mô phỏng), chỉ dẫn bằng giọng nói tiếng Việt,
// cảnh báo camera / biển báo phía trước, cảnh báo quá tốc độ, tự tính lại lộ trình khi đi sai.

import { haversine, bearing, projectOnLine, pointAlong, fmtDist, beep, unlockAudio } from './util.js';
import { speedLimitAt } from './routing.js';
import { fetchRouteHazards } from './overpass.js';
import { store } from './store.js';

// ---- Giọng nói ----
let viVoice = null;
function pickVoice() {
  const vs = window.speechSynthesis?.getVoices() || [];
  viVoice = vs.find(v => /^vi/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }

export function speak(text, { force = false, interrupt = false } = {}) {
  if (!force && !store.s.voice) return;
  if (!('speechSynthesis' in window)) return;
  if (interrupt) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'vi-VN';
  if (viVoice) u.voice = viVoice;
  u.rate = store.s.voiceRate || 1;
  speechSynthesis.speak(u);
}

function speechDist(m) {
  if (m >= 1000) {
    const km = Math.round(m / 100) / 10;
    return `${String(km).replace('.', ' phẩy ')} ki lô mét`;
  }
  const r = m > 300 ? Math.round(m / 100) * 100 : Math.round(m / 50) * 50;
  return `${Math.max(50, r)} mét`;
}

const HAZARD_SPEECH = {
  camera: h => `Phía trước DIST có camera giám sát tốc độ${h.limit ? `, tốc độ tối đa ${h.limit} ki lô mét một giờ` : ''}`,
  rail: () => 'Phía trước DIST có đường sắt cắt ngang, chú ý quan sát',
  toll: () => 'Phía trước DIST có trạm thu phí',
  bump: () => 'Phía trước có gờ giảm tốc',
  school: () => 'Phía trước là khu vực trường học, giảm tốc độ',
  curve: () => 'Phía trước có đường cong nguy hiểm',
  hazard: () => 'Phía trước có cảnh báo nguy hiểm, chú ý',
  limit: h => `Biển báo tốc độ tối đa ${h.limit} ki lô mét một giờ`
};
const HAZARD_WARN_DIST = { camera: 600, rail: 400, toll: 800, bump: 150, school: 250, curve: 250, hazard: 250, limit: 200 };

export class Navigator {
  constructor(core, hooks) {
    this.core = core;
    this.map = core.map;
    this.hooks = hooks; // { onUpdate, onArrive, onReroute, onPuck, onStop }
    this.active = false;
  }

  async start(route, waypoints, { simulate = false } = {}) {
    unlockAudio();
    this.route = route;
    this.waypoints = waypoints;     // [start, ..., dest]
    this.simulate = simulate;
    this.active = true;
    this.follow = true;
    this.lastIdx = 0;
    this.along = 0;
    this.offCount = 0;
    this.lastReroute = 0;
    this.announced = new Map();
    this.hazards = [];
    this.hazardWarned = new Set();
    this.lastOverspeed = 0;
    this.lastOverspeedVoice = 0;
    this.speedKmh = 0;
    this.simSpeed = store.s.simSpeed || 50;
    this.lastPos = null;
    this.arrived = false;
    this._setupRouteData();
    this.slowSince = null;
    this.lastJamCheck = 0;

    this._loadHazards();
    this._requestWakeLock();

    const first = route.steps[0];
    speak(`Bắt đầu dẫn đường. ${first ? first.text : ''}. Quãng đường ${speechDist(route.distance)}`, { interrupt: true });

    if (simulate) this._startSim();
    else this._startGps();

    this._userPanHandler = () => { if (this.active && this.follow) { this.follow = false; this.hooks.onFollowChange?.(false); } };
    this.map.on('dragstart', this._userPanHandler);
    this._emit(route.coords[0], 0, bearing(route.coords[0], route.coords[1] || route.coords[0]));
  }

  stop() {
    this.active = false;
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    clearInterval(this.simTimer);
    this.simTimer = null;
    if (this._userPanHandler) this.map.off('dragstart', this._userPanHandler);
    this.wakeLock?.release?.().catch(() => {});
    this.wakeLock = null;
    window.speechSynthesis?.cancel();
    this.core.setData('route-done', null);
    this.core.setData('route-signs', null);
    this.hooks.onStop?.();
  }

  recenter() {
    this.follow = true;
    this.hooks.onFollowChange?.(true);
    if (this.lastPos) this._camera(this.lastPos.point, this.lastPos.heading, true);
  }

  // Thời gian luỹ kế dọc tuyến (đã gồm tắc đường dự báo/trực tiếp) và danh sách đoạn tắc
  _setupRouteData() {
    const r = this.route;
    this.jams = r.jams || [];
    this.jamWarned = new Set();
    if (r.segDur?.length === r.coords.length - 1) {
      const t = [0];
      for (let i = 0; i < r.segDur.length; i++) t.push(t[i] + r.segDur[i]);
      this.cumT = t;
    } else this.cumT = null;
  }

  _remainTime() {
    const r = this.route;
    if (!this.cumT) return r.duration * (Math.max(0, r.distance - this.along) / Math.max(1, r.distance));
    const i = Math.min(this.lastIdx, this.cumT.length - 2);
    const segLen = Math.max(0.1, r.cum[i + 1] - r.cum[i]);
    const inSeg = Math.min(1, Math.max(0, (this.along - r.cum[i]) / segLen));
    return Math.max(0, this.cumT[this.cumT.length - 1] - (this.cumT[i] + (this.cumT[i + 1] - this.cumT[i]) * inSeg));
  }

  _expectedKmh() {
    const r = this.route, i = Math.min(this.lastIdx, r.coords.length - 2);
    if (r.segFree?.[i]) return ((r.cum[i + 1] - r.cum[i]) / r.segFree[i]) * 3.6;
    return (r.distance / Math.max(1, r.freeDuration || r.duration)) * 3.6;
  }

  // Tự phát hiện tắc đường: xe gần như đứng yên > 90 giây trên đoạn đường lẽ ra chạy > 20 km/h
  _detectJam(point, heading) {
    const now = performance.now();
    if (this.route.vehicle === 'foot') return;
    if (this.speedKmh < 8) {
      if (this.slowSince == null) { this.slowSince = now; this.slowAlong = this.along; }
      const remaining = this.route.distance - this.along;
      if (now - this.slowSince > 90000 && now - this.lastJamCheck > 180000 && remaining > 500 && this._expectedKmh() > 20) {
        this.lastJamCheck = now;
        this.hooks.onJamDetected?.({ point, heading, along: this.along, auto: true });
      }
    } else if (this.speedKmh > 15) this.slowSince = null;
  }

  setSimSpeed(v) { this.simSpeed = Math.max(5, Math.min(150, v)); store.set('simSpeed', this.simSpeed); }

  async _loadHazards(quiet = false) {
    try {
      const list = await fetchRouteHazards(this.route.coords, this.route.cum);
      if (!this.active) return;
      this.hazards = list.filter(h => h.kind !== 'signals' && h.kind !== 'stop' && h.kind !== 'giveway' && h.kind !== 'crossing');
      this.core.setData('route-signs', { type: 'FeatureCollection', features: this.hazards.map(h => ({ type: 'Feature', properties: { icon: h.icon, label: h.label }, geometry: { type: 'Point', coordinates: h.lngLat } })) });
      const cams = this.hazards.filter(h => h.kind === 'camera').length;
      if (!quiet) this.hooks.onInfo?.(cams ? `Có ${cams} camera trên lộ trình` : `Đã tải ${this.hazards.length} cảnh báo trên lộ trình`);
    } catch (e) {
      console.warn('Không tải được cảnh báo dọc tuyến', e);
    }
  }

  async _requestWakeLock() {
    try { this.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* không hỗ trợ */ }
  }

  _startGps() {
    if (!navigator.geolocation) { this.hooks.onInfo?.('Thiết bị không hỗ trợ định vị'); return; }
    this.watchId = navigator.geolocation.watchPosition(p => {
      const c = p.coords;
      this._onFix([c.longitude, c.latitude], c.speed, c.heading, c.accuracy);
    }, err => { if (err.code === 1) this.hooks.onInfo?.('Chưa cho phép truy cập vị trí. Vào Cài đặt › Quyền riêng tư › Dịch vụ định vị để bật.'); }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }

  _startSim() {
    const TICK = 500;
    let simAlong = 0;
    this.simTimer = setInterval(() => {
      if (!this.active) return;
      const lim = speedLimitAt(this.route, this.lastIdx);
      const v = lim ? Math.min(this.simSpeed, lim + 3) : this.simSpeed;
      simAlong += (v / 3.6) * (TICK / 1000);
      if (simAlong >= this.route.distance) simAlong = this.route.distance;
      const { point, idx } = pointAlong(this.route.coords, this.route.cum, simAlong);
      const nxt = pointAlong(this.route.coords, this.route.cum, simAlong + 15).point;
      this._onFix(point, v / 3.6, bearing(point, nxt), 5, idx);
      if (simAlong >= this.route.distance) clearInterval(this.simTimer);
    }, TICK);
    this._simReset = () => { simAlong = 0; };
  }

  _onFix(lngLat, speedMs, heading, accuracy = 10) {
    if (!this.active) return;
    const r = this.route;

    // Tốc độ: dùng GPS hoặc tự tính từ 2 điểm liên tiếp
    const now = performance.now();
    if (speedMs == null || isNaN(speedMs) || speedMs < 0) {
      if (this._prevFix) {
        const dt = (now - this._prevFix.t) / 1000;
        speedMs = dt > 0 ? haversine(this._prevFix.p, lngLat) / dt : 0;
      } else speedMs = 0;
    }
    this._prevFix = { p: lngLat, t: now };
    this.speedKmh = this.speedKmh * 0.4 + speedMs * 3.6 * 0.6;

    // Bám tuyến
    let pr = projectOnLine(lngLat, r.coords, r.cum, Math.max(0, this.lastIdx - 3), Math.min(r.coords.length - 1, this.lastIdx + 300));
    if (pr.dist > 60) pr = projectOnLine(lngLat, r.coords, r.cum);
    const offTol = Math.max(35, Math.min(80, (accuracy || 10) * 1.5));
    if (pr.dist > offTol) this.offCount++; else this.offCount = 0;

    if (this.offCount >= 3 && !this.simulate && now - this.lastReroute > 12000) {
      this.lastReroute = now;
      this.offCount = 0;
      speak('Đang tính lại lộ trình', { interrupt: true });
      this.hooks.onReroute?.(lngLat, heading);
      return;
    }

    if (pr.along + 1 >= this.along - 30 || pr.dist < 20) {
      this.lastIdx = pr.idx;
      this.along = pr.along;
    }
    const snapped = pr.dist <= offTol ? pr.point : lngLat;
    const routeHeading = bearing(r.coords[this.lastIdx], r.coords[Math.min(this.lastIdx + 1, r.coords.length - 1)]);
    const h = (this.speedKmh > 4 && heading != null && !isNaN(heading)) ? (pr.dist <= offTol ? routeHeading : heading) : routeHeading;
    this._emit(snapped, speedMs, h);
  }

  _emit(point, speedMs, heading) {
    const r = this.route;
    this.lastPos = { point, heading };
    this.hooks.onPuck?.(point, heading);

    // Phần đã đi
    const done = r.coords.slice(0, this.lastIdx + 1).concat([point]);
    if (done.length > 1) this.core.setData('route-done', { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: done } }] });

    // Bước kế tiếp
    let si = r.steps.findIndex(s => s.along > this.along + 3);
    if (si < 0) si = r.steps.length - 1;
    const step = r.steps[si];
    const next = r.steps[si + 1];
    const toStep = Math.max(0, step.along - this.along);
    const remaining = Math.max(0, r.distance - this.along);
    const remainTime = this._remainTime();

    this._voice(si, step, toStep);

    // Giới hạn tốc độ & quá tốc độ
    const limit = speedLimitAt(r, this.lastIdx);
    const tol = store.s.overspeedTolerance ?? 5;
    const overspeed = limit && this.speedKmh > limit + tol;
    const now = performance.now();
    if (overspeed) {
      if (now - this.lastOverspeed > 4000) { beep(990, 140, 2); this.lastOverspeed = now; }
      if (now - this.lastOverspeedVoice > 30000) { speak(`Bạn đang vượt quá tốc độ cho phép ${limit} ki lô mét một giờ`); this.lastOverspeedVoice = now; }
    }

    // Cảnh báo phía trước
    let hazard = null;
    for (const hz of this.hazards) {
      const d = hz.along - this.along;
      if (d < -10) continue;
      const warnAt = HAZARD_WARN_DIST[hz.kind] || 250;
      if (d <= warnAt) {
        if (!hazard) hazard = { ...hz, dist: Math.max(0, d) };
        if (!this.hazardWarned.has(hz.id) && store.s.cameraWarn) {
          this.hazardWarned.add(hz.id);
          const fn = HAZARD_SPEECH[hz.kind];
          if (fn) { beep(hz.kind === 'camera' ? 1250 : 700, 120, hz.kind === 'camera' ? 2 : 1); setTimeout(() => speak(fn(hz).replace('DIST', speechDist(d))), 450); }
        }
      }
      if (d > warnAt) break;
    }

    // Tắc đường phía trước
    let jam = null;
    for (const j of this.jams) {
      if (j.endAlong < this.along) continue;
      const d = j.startAlong - this.along;
      const warnAt = Math.max(600, Math.min(2500, (this.speedKmh / 3.6) * 60));
      if (d <= warnAt) {
        jam = { ...j, dist: Math.max(0, d), inside: d <= 0 };
        if (!this.jamWarned.has(j.startAlong) && store.s.trafficVoice !== false) {
          this.jamWarned.add(j.startAlong);
          const what = j.level === 'jam' ? 'đang tắc' : 'đang đông xe, đi chậm';
          const where = j.name ? `đường ${j.name} ` : '';
          const delay = j.delay >= 60 ? `, dự kiến chậm khoảng ${Math.round(j.delay / 60)} phút` : '';
          speak(d > 30 ? `Phía trước ${speechDist(d)}, ${where}${what}${delay}` : `Bạn đang vào đoạn ${where}${what}${delay}`);
        }
      }
      break;
    }
    if (!this.simulate || this.simSpeed < 8) this._detectJam(point, heading);

    // Camera bản đồ
    if (this.follow) this._camera(point, heading);

    this.hooks.onUpdate?.({
      step, next, stepIndex: si, toStep, remaining, remainTime,
      eta: new Date(Date.now() + remainTime * 1000),
      speedKmh: Math.round(this.speedKmh), limit, overspeed, hazard, jam
    });

    // Đến nơi
    if (!this.arrived && remaining < 25) {
      this.arrived = true;
      speak('Bạn đã đến nơi. Kết thúc dẫn đường.', { interrupt: true });
      this.hooks.onArrive?.();
    }
  }

  _voice(si, step, d) {
    if (!store.s.voice) return;
    const v = Math.max(this.speedKmh, 20) / 3.6;
    const key = si;
    const st = this.announced.get(key) || {};
    const nearD = Math.max(30, v * 4);
    const midD = Math.max(150, Math.min(600, v * 20));
    const farD = 1500;
    if (step.type === 'depart') return;
    if (d <= nearD && !st.near) {
      st.near = st.mid = st.far = true;
      speak(step.text, { interrupt: true });
    } else if (d <= midD && d > nearD * 1.5 && !st.mid) {
      st.mid = st.far = true;
      speak(`Sau ${speechDist(d)}, ${lowerFirst(step.text)}`);
    } else if (d <= farD && d > midD * 1.6 && !st.far && this.speedKmh > 45) {
      st.far = true;
      speak(`Sau ${speechDist(d)}, ${lowerFirst(step.text)}`);
    }
    this.announced.set(key, st);
  }

  _camera(point, heading, immediate = false) {
    const z = this.speedKmh > 80 ? 15.6 : this.speedKmh > 50 ? 16.2 : this.speedKmh > 25 ? 16.8 : 17.3;
    const h = this.map.getContainer().clientHeight;
    this.map.easeTo({
      center: point, bearing: heading, zoom: z,
      pitch: this.core.is3D ? 62 : 0,
      padding: { top: h * 0.42, bottom: 40, left: 0, right: 0 },
      duration: immediate ? 600 : (this.simulate ? 520 : 950), easing: t => t, essential: true
    });
  }

  replaceRoute(route) {
    this.route = route;
    this.lastIdx = 0; this.along = 0; this.announced.clear(); this.hazards = []; this.hazardWarned.clear();
    this._setupRouteData();
    this.slowSince = null;
    this._loadHazards(true);
    if (this.simulate) this._simReset?.();
  }
}

function lowerFirst(s) { return s ? s[0].toLowerCase() + s.slice(1) : s; }

export { fmtDist };
