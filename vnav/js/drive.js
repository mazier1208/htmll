// Chế độ lái xe tự do (không cần lộ trình): hiển thị tốc độ, giới hạn tốc độ của con đường đang đi,
// cảnh báo camera / đường sắt / trạm thu phí phía trước theo hướng di chuyển.

import { haversine, bearing, beep, unlockAudio } from './util.js';
import { overpass, parseSpeed, classify } from './overpass.js';
import { speak } from './navigation.js';
import { store } from './store.js';

const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

export class FreeDrive {
  constructor(hooks) {
    this.hooks = hooks; // { onUpdate, onPuck, onInfo }
    this.active = false;
  }

  start() {
    if (!navigator.geolocation) { this.hooks.onInfo?.('Thiết bị không hỗ trợ định vị'); return; }
    unlockAudio();
    this.active = true;
    this.limit = null; this.road = '';
    this.lastLimitAt = null; this.lastLimitT = 0;
    this.hazards = []; this.hazardCenter = null;
    this.warned = new Set();
    this.speed = 0; this.prev = null;
    speak('Bật chế độ lái xe. Ứng dụng sẽ cảnh báo camera và tốc độ.');
    this.watchId = navigator.geolocation.watchPosition(p => this._fix(p), err => { if (err.code === 1) this.hooks.onInfo?.('Chưa cho phép truy cập vị trí. Vào Cài đặt › Quyền riêng tư › Dịch vụ định vị để bật.'); },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
    try { navigator.wakeLock?.request('screen').then(w => { this.wakeLock = w; }).catch(() => {}); } catch {}
  }

  stop() {
    this.active = false;
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    this.wakeLock?.release?.().catch(() => {});
  }

  async _fix(p) {
    const c = p.coords, pos = [c.longitude, c.latitude], now = Date.now();
    let v = c.speed;
    let hd = c.heading;
    if (this.prev) {
      const d = haversine(this.prev.pos, pos), dt = (now - this.prev.t) / 1000;
      if (v == null || v < 0) v = dt > 0 ? d / dt : 0;
      if ((hd == null || isNaN(hd)) && d > 3) hd = bearing(this.prev.pos, pos);
    }
    if (hd == null || isNaN(hd)) hd = this.heading ?? 0;
    this.heading = hd;
    this.prev = { pos, t: now };
    this.speed = this.speed * 0.4 + (v || 0) * 3.6 * 0.6;
    this.hooks.onPuck?.(pos, hd);

    // Giới hạn tốc độ của con đường gần nhất
    if (!this.lastLimitAt || haversine(this.lastLimitAt, pos) > 150 || now - this.lastLimitT > 25000) {
      this.lastLimitAt = pos; this.lastLimitT = now;
      this._queryLimit(pos).catch(() => {});
    }
    // Danh sách cảnh báo trong bán kính 2 km
    if (!this.hazardCenter || haversine(this.hazardCenter, pos) > 1200) {
      this.hazardCenter = pos;
      this._queryHazards(pos).catch(() => {});
    }

    // Cảnh báo phía trước theo hướng đi
    let ahead = null;
    for (const h of this.hazards) {
      const d = haversine(pos, h.lngLat);
      if (d > 500) continue;
      if (angleDiff(bearing(pos, h.lngLat), hd) > 35 && d > 25) continue;
      if (!ahead || d < ahead.dist) ahead = { ...h, dist: d };
      if (!this.warned.has(h.id) && store.s.cameraWarn && (h.kind === 'camera' ? d < 500 : d < 250)) {
        this.warned.add(h.id);
        beep(h.kind === 'camera' ? 1250 : 700, 120, h.kind === 'camera' ? 2 : 1);
        setTimeout(() => speak(`Phía trước ${Math.round(d / 50) * 50} mét: ${h.label}`), 400);
      }
    }

    const tol = store.s.overspeedTolerance ?? 5;
    const overspeed = this.limit && this.speed > this.limit + tol;
    if (overspeed && (!this._os || now - this._os > 5000)) { beep(990, 140, 2); this._os = now; }
    if (overspeed && (!this._osv || now - this._osv > 30000)) { speak(`Vượt quá tốc độ cho phép ${this.limit} ki lô mét một giờ`); this._osv = now; }

    this.hooks.onUpdate?.({ pos, heading: hd, speedKmh: Math.round(this.speed), limit: this.limit, road: this.road, overspeed, hazard: ahead });
  }

  async _queryLimit(pos) {
    const q = `[out:json][timeout:10];way(around:30,${pos[1]},${pos[0]})["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"];out tags center;`;
    const j = await overpass(q);
    if (!j.elements.length) return;
    let best = j.elements[0], bd = Infinity;
    for (const e of j.elements) { const d = e.center ? haversine(pos, [e.center.lon, e.center.lat]) : 1e9; if (d < bd) { bd = d; best = e; } }
    const t = best.tags;
    this.limit = parseSpeed(t['maxspeed:motorcycle'] && store.s.vehicle === 'motorbike' ? t['maxspeed:motorcycle'] : t.maxspeed);
    this.road = t['name:vi'] || t.name || t.ref || '';
  }

  async _queryHazards(pos) {
    const a = `(around:2000,${pos[1]},${pos[0]})`;
    const q = `[out:json][timeout:15];(node["highway"="speed_camera"]${a};node["enforcement"="maxspeed"]${a};node["man_made"="surveillance"]["surveillance:zone"="traffic"]${a};node["railway"="level_crossing"]${a};node["barrier"="toll_booth"]${a};node["hazard"]${a};);out body;`;
    const j = await overpass(q);
    this.hazards = j.elements.map(e => ({ ...classify(e.tags || {}), lngLat: [e.lon, e.lat], id: e.id })).filter(h => h.icon);
  }
}
