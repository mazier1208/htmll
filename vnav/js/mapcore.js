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

// ---------------------------------------------------------------------
//  Chữ trên bản đồ dễ đọc hơn: bỏ chữ nghiêng (khó đọc dấu tiếng Việt),
//  chữ to hơn, viền chữ dày hơn, bớt địa điểm nhỏ khi chưa phóng to.
// ---------------------------------------------------------------------
const ROAD_NAME_SIZE = ['interpolate', ['linear'], ['zoom'], 13, 12, 16, 13.5, 18, 15.5];
const POI_SIZE = ['interpolate', ['linear'], ['zoom'], 15, 12.5, 18, 14];
// Mức zoom bắt đầu hiện các nhóm địa điểm (theo hạng): nhóm nhỏ chỉ hiện khi phóng to hẳn
const POI_MINZOOM = { poi_r1: 15, poi_r7: 16, poi_r20: 18 };
function tuneLabels(style, type) {
  const light = type === 'standard';
  for (const l of style.layers) {
    if (l.type !== 'symbol' || !l.layout) continue;
    const sl = l['source-layer'], lay = l.layout, paint = (l.paint ||= {});
    const italic = JSON.stringify(lay['text-font'] || '').includes('Italic');
    const isWater = sl === 'water_name' || sl === 'waterway';
    if (italic && !isWater) lay['text-font'] = FONT;
    if (sl === 'poi') {
      if (lay['text-field']) {
        lay['text-size'] = POI_SIZE;
        lay['text-max-width'] = 8;
        paint['text-halo-width'] = 1.6;
        if (light && l.id !== 'poi_transit') paint['text-color'] = '#4e5258';
      }
      if (POI_MINZOOM[l.id]) l.minzoom = POI_MINZOOM[l.id];
    }
    if (sl === 'transportation_name' && lay['text-field'] && !lay['icon-image']) {
      lay['text-size'] = ROAD_NAME_SIZE;
      paint['text-halo-width'] = 1.6;
      if (light) paint['text-color'] = l.id.includes('major') ? '#3c4043' : '#5f6368';
    }
    if (sl === 'place' && light && JSON.stringify(l.filter || '').match(/suburb|quarter|neighbourhood/)) paint['text-color'] = '#5f6368';
  }
}

// ---------------------------------------------------------------------
//  Vệ tinh kiểu "hybrid": ảnh là chính, chỉ phủ vài nét đường mảnh và nhãn
//  cần thiết. Ẩn toàn bộ nét đường gốc (viền trắng, đường mòn, đường nội bộ,
//  mũi tên một chiều…) vì trên ảnh chúng thành một lưới trắng rối mắt.
// ---------------------------------------------------------------------
const LINE_ONLY = ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false];
const NOT_TUNNEL = ['!=', ['get', 'brunnel'], 'tunnel'];
const roadCls = list => ['all', LINE_ONLY, NOT_TUNNEL, ['match', ['get', 'class'], list, true, false]];
function hybridRoadLayers() {
  const L = (id, cls, minzoom, color, opacity, width) => ({
    id, type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom, filter: roadCls(cls),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-opacity': opacity, 'line-width': width }
  });
  return [
    L('sat-road-service', ['service'], 16.5, '#ffffff', 0.22, ['interpolate', ['exponential', 1.5], ['zoom'], 16.5, 0.5, 18, 1.6, 20, 4]),
    L('sat-road-minor', ['minor'], 14, '#ffffff',
      ['interpolate', ['linear'], ['zoom'], 14, 0.12, 15.5, 0.3, 18, 0.45],
      ['interpolate', ['exponential', 1.5], ['zoom'], 14, 0.4, 16, 1.1, 18, 3, 20, 7]),
    L('sat-road-mid', ['secondary', 'tertiary'], 10, '#ffffff',
      ['interpolate', ['linear'], ['zoom'], 10, 0.3, 14, 0.5, 17, 0.6],
      ['interpolate', ['exponential', 1.5], ['zoom'], 10, 0.5, 13, 0.9, 15, 1.8, 18, 5, 20, 10]),
    L('sat-road-major', ['motorway', 'trunk', 'primary'], 5, '#ffd36a',
      ['interpolate', ['linear'], ['zoom'], 5, 0.5, 10, 0.75, 16, 0.8],
      ['interpolate', ['exponential', 1.5], ['zoom'], 5, 0.4, 10, 0.9, 13, 1.6, 15, 2.6, 18, 6.5, 20, 13])
  ];
}
function satelliteHybrid(style) {
  style.sources.satellite = { type: 'raster', tiles: [SOURCES.satellite], tileSize: 256, maxzoom: 19, attribution: SOURCES.satelliteAttribution };
  const hide = l => { l.layout = { ...(l.layout || {}), visibility: 'none' }; };
  for (const l of style.layers) {
    const sl = l['source-layer'];
    if (l.type === 'fill' || l.type === 'raster' || l.type === 'hillshade') { hide(l); continue; }
    if (l.type === 'line') { if (!(sl === 'boundary' && /_2$|disputed/.test(l.id))) hide(l); continue; }
    if (l.type !== 'symbol') continue;
    const lay = l.layout || {}, paint = (l.paint ||= {});
    // Bớt chữ: không mũi tên một chiều, không tên đường mòn, địa điểm nhỏ
    if (sl === 'transportation' || /path|oneway|one_way/.test(l.id)) { hide(l); continue; }
    if (sl === 'poi' && l.id !== 'poi_transit') { if (l.id === 'poi_r1') l.minzoom = 16; else { hide(l); continue; } }
    if (sl === 'transportation_name' && lay['icon-image']) {
      // Biển số đường: chỉ giữ cho cao tốc / quốc lộ lớn, giữ màu gốc của biển
      l.filter = ['all', l.filter || true, ['match', ['get', 'class'], ['motorway', 'trunk'], true, false]];
      continue;
    }
    if (sl === 'transportation_name' && /minor/.test(l.id)) l.minzoom = 16;
    if (!lay['text-field']) continue;
    const water = sl === 'water_name' || sl === 'waterway';
    paint['text-color'] = water ? '#bfe0ff' : '#ffffff';
    paint['text-halo-color'] = 'rgba(0,0,0,0.78)';
    paint['text-halo-width'] = 1.6;
    paint['text-halo-blur'] = 0.4;
  }
  const bgIdx = style.layers.findIndex(l => l.type === 'background');
  if (bgIdx >= 0) style.layers[bgIdx].paint = { 'background-color': '#28302a' };
  style.layers.splice(bgIdx + 1, 0, { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-fade-duration': 150 } });
  // Chèn ngay trước lớp chữ đầu tiên: lộ trình chỉ đường (thêm sau, cũng trước lớp này) sẽ nằm trên các nét đường
  const symIdx = style.layers.findIndex(l => l.type === 'symbol');
  style.layers.splice(symIdx < 0 ? style.layers.length : symIdx, 0, ...hybridRoadLayers());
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

  tuneLabels(style, type);
  if (type === 'satellite') satelliteHybrid(style);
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
    this.map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: SOURCES.demAttribution }), 'bottom-left');
    // Nguồn dữ liệu thu gọn thành nút (i) – bấm để xem, không che bản đồ
    // (MapLibre tự mở rộng hộp mỗi khi nội dung nguồn thay đổi; chỉ mở khi người dùng bấm)
    const attrib = this.map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    if (attrib) {
      let userOpened = false;
      attrib.addEventListener('pointerdown', () => { userOpened = true; }, true);
      attrib.addEventListener('keydown', () => { userOpened = true; }, true);
      new MutationObserver(() => {
        if (!userOpened && attrib.classList.contains('maplibregl-compact-show')) attrib.classList.remove('maplibregl-compact-show');
      }).observe(attrib, { attributes: true, attributeFilter: ['class'] });
      this.map.on('dragstart', () => { userOpened = false; });
    }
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
