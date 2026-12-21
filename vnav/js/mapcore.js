// Lõi bản đồ: khởi tạo MapLibre, các kiểu bản đồ (tiêu chuẩn / vệ tinh / địa hình / ban đêm),
// 3D toà nhà, địa hình 3D, đổ bóng núi, nhãn tiếng Việt và các lớp phủ của ứng dụng.

import { SOURCES, VN_LABELS, DEFAULT_VIEW } from './config.js';
import { addSignImages, handleMissingImage } from './icons.js';
import { store } from './store.js';

const maplibregl = window.maplibregl;
const EMPTY = { type: 'FeatureCollection', features: [] };
const VI_NAME = ['coalesce', ['get', 'name:vi'], ['get', 'name'], ['get', 'name:latin']];
const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];

const styleCache = {};
async function loadBaseStyle(url) {
  if (styleCache[url]) return structuredClone(styleCache[url]);
  const r = await fetch(url);
  if (!r.ok) throw new Error('Không tải được kiểu bản đồ');
  styleCache[url] = await r.json();
  return structuredClone(styleCache[url]);
}

function localizeLabels(style) {
  for (const l of style.layers) {
    if (l.type !== 'symbol' || !l.layout || !l.layout['text-field']) continue;
    const tf = JSON.stringify(l.layout['text-field']);
    if (!/name/.test(tf)) continue;          // giữ nguyên số hiệu đường (ref)
    l.layout['text-field'] = VI_NAME;
  }
  return style;
}

export { buildingLayers };

function firstSymbolId(style) {
  const l = style.layers.find(l => l.type === 'symbol');
  return l ? l.id : undefined;
}

// Toà nhà 3D: tường có cửa sổ theo loại nhà (nhà phố / chung cư / cao ốc kính) + mái riêng
const H = ['coalesce', ['get', 'render_height'], 6];
const BASE = ['coalesce', ['get', 'render_min_height'], 0];
function buildingLayers(type) {
  const n = type === 'night' ? '-n' : '';
  const heightZ = ['interpolate', ['linear'], ['zoom'], 14, 0, 15, H];
  // Mái nhà: màu ngói đỏ / xi măng / tôn thay đổi theo từng nhà cho tự nhiên
  const roofHouse = ['match', ['%', ['to-number', ['id'], 0], 4], 0, '#b4614a', 1, '#a7a39c', 2, '#c7b393', '#8f9aa3'];
  const roof = type === 'night' ? '#3b4250'
    : ['step', H, roofHouse, 12, '#c9cdd0', 35, '#7f8d99'];
  return [
    {
      id: 'vn-building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 14,
      filter: ['!=', ['get', 'hide_3d'], true],
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-pattern': ['step', H, 'facade-house' + n, 12, 'facade-apt' + n, 35, 'facade-tower' + n],
        'fill-extrusion-height': heightZ,
        'fill-extrusion-base': BASE,
        'fill-extrusion-opacity': 0.97
      }
    },
    {
      id: 'vn-building-roof', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', minzoom: 15,
      filter: ['!=', ['get', 'hide_3d'], true],
      layout: { visibility: 'none' },
      paint: {
        'fill-extrusion-color': roof,
        'fill-extrusion-base': H,
        'fill-extrusion-height': ['+', H, 0.4],
        'fill-extrusion-opacity': 1
      }
    }
  ];
}

async function buildStyle(type) {
  const custom = store.s.customStyle?.trim();
  if (custom && type === 'standard') {
    try { return { style: localizeLabels(await loadBaseStyle(custom)), hasOmt: false }; }
    catch (e) { console.warn('Style tùy chỉnh lỗi, dùng mặc định', e); }
  }

  let style;
  if (type === 'terrain') {
    style = {
      version: 8, glyphs: SOURCES.glyphs,
      sources: {
        topo: { type: 'raster', tiles: SOURCES.topo, tileSize: 256, maxzoom: 17, attribution: SOURCES.topoAttribution }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#f2efe9' } },
        { id: 'topo', type: 'raster', source: 'topo', paint: { 'raster-fade-duration': 150 } }
      ]
    };
    return { style, hasOmt: false };
  }

  const url = type === 'night' ? SOURCES.styleNight : SOURCES.styleStandard;
  try { style = await loadBaseStyle(url); }
  catch (e) { style = await loadBaseStyle(SOURCES.styleStandard); }
  localizeLabels(style);

  // Bỏ lớp 3D có sẵn, thay bằng lớp do ứng dụng điều khiển
  style.layers = style.layers.filter(l => l.type !== 'fill-extrusion');
  const sym = firstSymbolId(style);
  const symIdx = style.layers.findIndex(l => l.id === sym);
  if (style.sources?.openmaptiles) style.layers.splice(symIdx < 0 ? style.layers.length : symIdx, 0, ...buildingLayers(type));

  if (type === 'satellite') {
    style.sources.satellite = { type: 'raster', tiles: [SOURCES.satellite], tileSize: 256, maxzoom: 19, attribution: SOURCES.satelliteAttribution };
    const bgIdx = style.layers.findIndex(l => l.type === 'background');
    style.layers.splice(bgIdx + 1, 0, { id: 'satellite', type: 'raster', source: 'satellite' });
    for (const l of style.layers) {
      if (l.type === 'fill' || (l.type === 'line' && l['source-layer'] !== 'transportation' && l['source-layer'] !== 'boundary')) {
        l.layout = { ...(l.layout || {}), visibility: 'none' };
      }
      if (l.type === 'line' && l['source-layer'] === 'transportation') {
        l.paint = { ...(l.paint || {}), 'line-opacity': 0.55 };
      }
      if (l.type === 'symbol') {
        l.paint = { ...(l.paint || {}), 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.85)', 'text-halo-width': 1.4 };
      }
    }
  }
  return { style, hasOmt: true };
}

export class MapCore {
  constructor(container) {
    this.data = {};
    this.mapType = store.s.mapType;
    this.is3D = false;
    const v = store.lastView || DEFAULT_VIEW;
    this.map = new maplibregl.Map({
      container,
      style: { version: 8, glyphs: SOURCES.glyphs, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f2efe9' } }] },
      center: v.center, zoom: v.zoom, bearing: v.bearing || 0, pitch: v.pitch || 0,
      maxPitch: 80,
      attributionControl: false,
      dragRotate: true, touchPitch: true, pitchWithRotate: true,
      cooperativeGestures: false,
      fadeDuration: 150,
      cancelPendingTileRequestsWhileZooming: true
    });
    this.map.touchZoomRotate.enableRotation();
    this.map.addControl(new maplibregl.AttributionControl({
      compact: true,
      customAttribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> · OpenFreeMap · ' + SOURCES.demAttribution
    }), 'bottom-left');
    this.map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 90 }), 'bottom-left');

    this.map.on('styleimagemissing', e => handleMissingImage(this.map, e.id));
    this.map.on('style.load', () => this._onStyle());
    this.map.on('moveend', () => {
      const c = this.map.getCenter();
      store.setView({ center: [c.lng, c.lat], zoom: this.map.getZoom(), bearing: this.map.getBearing(), pitch: this.map.getPitch() });
    });
    // Sẵn sàng khi bản đồ tải xong; nếu một nguồn ô bản đồ bị lỗi/chậm thì không chờ mãi
    this.ready = new Promise(res => {
      this.map.once('load', res);
      this.map.once('style.load', () => setTimeout(res, 4000));
      setTimeout(res, 12000);
    });
    this.setMapType(this.mapType);
  }

  async setMapType(type) {
    this.mapType = type;
    store.set('mapType', type);
    try {
      const { style, hasOmt } = await buildStyle(type);
      this.hasOmt = hasOmt;
      this.baseSymbol = firstSymbolId(style);
      this.map.setStyle(style, { diff: false });
    } catch (e) {
      console.error(e);
      this.onError?.('Không tải được bản đồ. Kiểm tra kết nối mạng.');
    }
  }

  _onStyle() {
    const m = this.map;
    addSignImages(m);

    // Nguồn độ cao
    if (!m.getSource('dem')) m.addSource('dem', { type: 'raster-dem', tiles: [SOURCES.dem], tileSize: 256, maxzoom: 15, encoding: 'terrarium' });
    if (!m.getSource('dem-hs')) m.addSource('dem-hs', { type: 'raster-dem', tiles: [SOURCES.dem], tileSize: 256, maxzoom: 15, encoding: 'terrarium' });

    const before = m.getLayer(this.baseSymbol) ? this.baseSymbol : undefined;
    m.addLayer({
      id: 'hillshade', type: 'hillshade', source: 'dem-hs',
      layout: { visibility: 'none' },
      paint: {
        'hillshade-exaggeration': this.mapType === 'terrain' ? 0.45 : 0.3,
        'hillshade-shadow-color': this.mapType === 'night' ? '#000' : '#473B24',
        'hillshade-highlight-color': this.mapType === 'night' ? '#334' : '#fff',
        'hillshade-accent-color': '#5a5a5a'
      }
    }, before);

    const src = (id) => { if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: this.data[id] || EMPTY }); };
    ['route-alt', 'route', 'route-done', 'speedlimits', 'signs', 'route-signs', 'pois', 'measure', 'vn-labels'].forEach(src);
    m.getSource('vn-labels').setData(VN_LABELS);

    // Lộ trình phương án khác
    m.addLayer({ id: 'route-alt-casing', type: 'line', source: 'route-alt', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#7a8aa0', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 6, 16, 13] } }, before);
    m.addLayer({ id: 'route-alt', type: 'line', source: 'route-alt', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#b7c4d6', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4, 16, 9] } }, before);
    // Lộ trình chính
    m.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#0b4fa8', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 7, 16, 15] } }, before);
    m.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'congestion'], 'slow', '#f4a000', 'jam', '#d83a2e', '#1a73e8'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4.5, 16, 10] } }, before);
    m.addLayer({ id: 'route-arrows', type: 'symbol', source: 'route', minzoom: 14,
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 90, 'text-field': '›', 'text-size': 22, 'text-font': FONT_BOLD,
        'text-keep-upright': false, 'text-allow-overlap': true, 'text-rotation-alignment': 'map' },
      paint: { 'text-color': '#ffffff', 'text-opacity': 0.9 } });
    m.addLayer({ id: 'route-done', type: 'line', source: 'route-done', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#9aa4b1', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 4.5, 16, 10] } }, before);

    // Toà nhà 3D bật/tắt
    for (const id of ['vn-building-3d', 'vn-building-roof']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', this.is3D && store.s.buildings3d ? 'visible' : 'none');
    // Ánh sáng chếch từ phía nam như nắng thật để các mặt tường có sáng tối
    try { m.setLight({ anchor: 'map', position: [1.3, 200, 40], color: '#ffffff', intensity: 0.42 }); } catch { /* bỏ qua */ }

    // Giới hạn tốc độ trên đường
    m.addLayer({ id: 'speedlimits', type: 'symbol', source: 'speedlimits', minzoom: 14,
      layout: { 'symbol-placement': 'line', 'symbol-spacing': 260, 'icon-image': ['concat', 'limit-', ['get', 'limit']],
        'icon-size': 0.85, 'icon-rotation-alignment': 'viewport', 'icon-allow-overlap': false, 'icon-padding': 4 } });

    // Biển báo, camera
    m.addLayer({ id: 'signs', type: 'symbol', source: 'signs', minzoom: 13, filter: ['!=', ['get', 'kind'], 'camera'],
      layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 17, 1],
        'symbol-sort-key': ['get', 'prio'], 'icon-padding': 1 } });
    m.addLayer({ id: 'signs-cam', type: 'symbol', source: 'signs', minzoom: 12, filter: ['==', ['get', 'kind'], 'camera'],
      layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.6, 17, 1], 'icon-allow-overlap': true } });
    m.addLayer({ id: 'route-signs', type: 'symbol', source: 'route-signs',
      layout: { 'icon-image': ['get', 'icon'], 'icon-size': 0.95, 'icon-allow-overlap': true } });

    // Địa điểm tìm thấy
    m.addLayer({ id: 'pois', type: 'symbol', source: 'pois',
      layout: { 'icon-image': 'poi-dot', 'icon-size': 0.6, 'icon-allow-overlap': true,
        'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9 },
      paint: { 'text-color': '#c5221f', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });

    // Đo khoảng cách
    m.addLayer({ id: 'measure-line', type: 'line', source: 'measure', filter: ['==', '$type', 'LineString'],
      paint: { 'line-color': '#111', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } });
    m.addLayer({ id: 'measure-pts', type: 'circle', source: 'measure', filter: ['==', '$type', 'Point'],
      paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#111', 'circle-stroke-width': 2.5 } });

    // Nhãn chủ quyền biển đảo Việt Nam
    m.addLayer({ id: 'vn-labels', type: 'symbol', source: 'vn-labels', maxzoom: 9,
      layout: { 'text-field': ['get', 'name'], 'text-font': ['match', ['get', 'kind'], 'sea', ['literal', FONT_BOLD], ['literal', FONT]],
        'text-size': ['match', ['get', 'kind'], 'sea', 18, 'island', 13, 12],
        'text-letter-spacing': ['match', ['get', 'kind'], 'sea', 0.35, 0.05],
        'text-allow-overlap': true, 'text-ignore-placement': true, 'symbol-sort-key': 0 },
      paint: { 'text-color': this.mapType === 'satellite' || this.mapType === 'night' ? '#cfe3ff' : '#1d5fa8',
        'text-halo-color': this.mapType === 'satellite' || this.mapType === 'night' ? 'rgba(0,0,0,.7)' : 'rgba(255,255,255,.85)', 'text-halo-width': 1.4 } });

    this.applyDetailSettings();
    this.onStyleReady?.();
  }

  // Áp dụng các tuỳ chọn lớp: địa hình 3D, đổ bóng, biển báo...
  applyDetailSettings() {
    const m = this.map, s = store.s;
    const vis = (id, on) => m.getLayer(id) && m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    vis('hillshade', s.hillshade && (this.mapType === 'terrain' || this.mapType === 'standard' || this.mapType === 'night'));
    vis('vn-building-3d', this.is3D && s.buildings3d);
    vis('vn-building-roof', this.is3D && s.buildings3d);
    vis('signs', s.signs);
    vis('signs-cam', s.signs);
    vis('speedlimits', s.speedLimits);
    const wantTerrain = s.terrain3d || (this.is3D && this.mapType === 'terrain');
    try {
      m.setTerrain(wantTerrain ? { source: 'dem', exaggeration: this.mapType === 'terrain' ? 1.5 : 1.2 } : null);
    } catch (e) { console.warn(e); }
    try {
      m.setSky(this.mapType === 'night'
        ? { 'sky-color': '#0b1220', 'horizon-color': '#1c2738', 'fog-color': '#121a28', 'sky-horizon-blend': 0.6, 'atmosphere-blend': 0.4 }
        : { 'sky-color': '#8ec5ff', 'horizon-color': '#e8f1ff', 'fog-color': '#ffffff', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4, 'atmosphere-blend': 0.6 });
    } catch (e) { /* phiên bản cũ */ }
  }

  set3D(on, animate = true) {
    this.is3D = on;
    this.applyDetailSettings();
    const opts = { pitch: on ? 60 : 0, duration: animate ? 700 : 0 };
    if (on && this.map.getZoom() < 15) opts.zoom = Math.max(this.map.getZoom(), 15.5);
    if (!on) opts.bearing = this.map.getBearing();
    this.map.easeTo(opts);
  }

  setData(id, fc) {
    this.data[id] = fc || EMPTY;
    const s = this.map.getSource(id);
    if (s) s.setData(this.data[id]);
  }
}

export { EMPTY };
