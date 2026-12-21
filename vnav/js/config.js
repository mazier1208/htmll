export const APP_VERSION = '1.5.0';

// Cấu hình nguồn dữ liệu bản đồ. Tất cả đều là dịch vụ mở/miễn phí, không cần API key.
// Có thể thay bằng nguồn trả phí (Vietmap, Goong, MapTiler...) trong phần Cài đặt > "Style URL tùy chỉnh".

export const VN_BOUNDS = [[102.1, 8.0], [117.5, 23.5]]; // gồm cả Hoàng Sa, Trường Sa
export const VN_SEARCH_BBOX = '102.1,8.0,117.5,23.5';
export const DEFAULT_VIEW = { center: [105.8542, 21.0285], zoom: 12 }; // Hà Nội

export const SOURCES = {
  // Bản đồ vector (OpenStreetMap / OpenMapTiles schema)
  styleStandard: 'https://tiles.openfreemap.org/styles/liberty',
  styleNight: 'https://tiles.openfreemap.org/styles/dark',
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',

  // Ảnh vệ tinh
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  satelliteAttribution: 'Ảnh vệ tinh © Esri, Maxar, Earthstar Geographics',

  // Bản đồ địa hình (raster có đường đồng mức)
  topo: [
    'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
    'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
    'https://c.tile.opentopomap.org/{z}/{x}/{y}.png'
  ],
  topoAttribution: '© OpenTopoMap (CC-BY-SA), © OpenStreetMap',

  // Độ cao số (DEM) cho địa hình 3D và đổ bóng núi
  dem: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  demAttribution: 'Độ cao © Mapzen/AWS Terrain Tiles',

  // Định tuyến (OSRM)
  routing: {
    car: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    motorbike: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
    foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving'
  },
  routingFallback: 'https://router.project-osrm.org/route/v1/driving',

  // Tìm kiếm địa chỉ
  photon: 'https://photon.komoot.io/api/',
  nominatim: 'https://nominatim.openstreetmap.org',

  // Biển báo, camera, giới hạn tốc độ, địa điểm (OSM Overpass)
  overpass: [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
  ],

  // Thời tiết
  weather: 'https://api.open-meteo.com/v1/forecast'
};

// Danh mục tìm quanh đây (thẻ OSM)
export const CATEGORIES = [
  { id: 'fuel', label: 'Cây xăng', icon: '⛽', q: '["amenity"="fuel"]' },
  { id: 'charging', label: 'Trạm sạc', icon: '🔌', q: '["amenity"="charging_station"]' },
  { id: 'restaurant', label: 'Nhà hàng', icon: '🍜', q: '["amenity"~"^(restaurant|fast_food|food_court)$"]' },
  { id: 'cafe', label: 'Cà phê', icon: '☕', q: '["amenity"="cafe"]' },
  { id: 'atm', label: 'ATM', icon: '🏧', q: '["amenity"~"^(atm|bank)$"]' },
  { id: 'parking', label: 'Bãi đỗ xe', icon: '🅿️', q: '["amenity"~"^(parking|motorcycle_parking)$"]' },
  { id: 'hotel', label: 'Khách sạn', icon: '🏨', q: '["tourism"~"^(hotel|guest_house|motel|hostel)$"]' },
  { id: 'hospital', label: 'Bệnh viện', icon: '🏥', q: '["amenity"~"^(hospital|clinic)$"]' },
  { id: 'pharmacy', label: 'Nhà thuốc', icon: '💊', q: '["amenity"="pharmacy"]' },
  { id: 'repair', label: 'Sửa xe', icon: '🔧', q: '["shop"~"^(car_repair|motorcycle_repair|tyres|motorcycle)$"]' },
  { id: 'police', label: 'Công an', icon: '👮', q: '["amenity"="police"]' },
  { id: 'toilets', label: 'Nhà vệ sinh', icon: '🚻', q: '["amenity"="toilets"]' },
  { id: 'market', label: 'Siêu thị/Chợ', icon: '🛒', q: '["shop"~"^(supermarket|convenience|mall)$"]' },
  { id: 'attraction', label: 'Du lịch', icon: '📸', q: '["tourism"~"^(attraction|viewpoint|museum)$"]' }
];

// Nhãn chủ quyền: luôn hiển thị trên mọi kiểu bản đồ
export const VN_LABELS = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { name: 'Quần đảo Hoàng Sa\n(Việt Nam)', kind: 'island' }, geometry: { type: 'Point', coordinates: [112.0, 16.5] } },
    { type: 'Feature', properties: { name: 'Quần đảo Trường Sa\n(Việt Nam)', kind: 'island' }, geometry: { type: 'Point', coordinates: [114.3, 10.0] } },
    { type: 'Feature', properties: { name: 'BIỂN ĐÔNG', kind: 'sea' }, geometry: { type: 'Point', coordinates: [113.2, 13.6] } },
    { type: 'Feature', properties: { name: 'Vịnh Bắc Bộ', kind: 'bay' }, geometry: { type: 'Point', coordinates: [107.6, 20.2] } },
    { type: 'Feature', properties: { name: 'Vịnh Thái Lan', kind: 'bay' }, geometry: { type: 'Point', coordinates: [102.0, 10.0] } }
  ]
};
