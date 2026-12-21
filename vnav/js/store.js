// Lưu trữ cục bộ: cài đặt, địa điểm đã lưu, lịch sử tìm kiếm

const KEY = 'vnav.v1';

const defaults = {
  settings: {
    mapType: 'standard',     // standard | satellite | terrain | night
    buildings3d: true,
    terrain3d: false,
    hillshade: true,
    signs: true,             // lớp biển báo & camera
    speedLimits: true,       // nhãn giới hạn tốc độ trên đường
    voice: true,
    voiceRate: 1,
    overspeedTolerance: 5,   // km/h vượt quá giới hạn thì cảnh báo
    cameraWarn: true,
    autoNight: false,
    vehicle: 'car',          // car | motorbike | bike | foot
    avoidHighway: false,
    avoidToll: false,
    avoidFerry: false,
    customStyle: '',
    geocoder: 'osm',         // osm | vietmap | goong
    geoKey: '',
    simSpeed: 50,
    routeEngine: 'vnav',     // vnav (tự tính trên máy) | osrm (máy chủ)
    routePref: 'fastest',    // fastest | shortest
    traffic: true,           // tính tắc đường (dự báo giờ cao điểm + báo cáo + trực tiếp)
    trafficVoice: true,      // đọc cảnh báo tắc đường khi dẫn đường
    tomtomKey: '',           // API key TomTom Traffic (tuỳ chọn) cho dữ liệu trực tiếp
    trafficLayer: false      // lớp màu giao thông trực tiếp trên bản đồ (cần key)
  },
  places: { home: null, work: null, saved: [] },
  history: [],
  lastView: null
};

let state;
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
  state = {
    ...defaults, ...raw,
    settings: { ...defaults.settings, ...(raw.settings || {}) },
    places: { ...defaults.places, ...(raw.places || {}) }
  };
} catch { state = structuredClone(defaults); }

const listeners = new Set();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* đầy bộ nhớ */ }
  listeners.forEach(fn => fn(state));
}

export const store = {
  get s() { return state.settings; },
  get places() { return state.places; },
  get history() { return state.history; },
  get lastView() { return state.lastView; },
  set(key, value) { state.settings[key] = value; save(); },
  setView(v) { state.lastView = v; try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} },
  onChange(fn) { listeners.add(fn); },

  addHistory(place) {
    const id = placeId(place);
    const prev = state.history.find(p => placeId(p) === id);
    const item = { ...place, hits: (prev?.hits || 1) + (prev ? 1 : 0), at: Date.now() };
    state.history = [item, ...state.history.filter(p => placeId(p) !== id)].slice(0, 30);
    save();
  },
  clearHistory() { state.history = []; save(); },

  isSaved(place) { const id = placeId(place); return state.places.saved.some(p => placeId(p) === id); },
  toggleSaved(place) {
    const id = placeId(place);
    if (this.isSaved(place)) state.places.saved = state.places.saved.filter(p => placeId(p) !== id);
    else state.places.saved = [place, ...state.places.saved];
    save();
    return this.isSaved(place);
  },
  setHome(place) { state.places.home = place; save(); },
  setWork(place) { state.places.work = place; save(); },
  reset() { localStorage.removeItem(KEY); location.reload(); }
};

export function placeId(p) {
  return `${p.name}|${p.lngLat[0].toFixed(5)},${p.lngLat[1].toFixed(5)}`;
}
