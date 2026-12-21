// Service worker: chạy ngoại tuyến phần giao diện, lưu đệm ô bản đồ đã xem
const VERSION = 'vnav-v12';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css',
  'js/app.js', 'js/config.js', 'js/util.js', 'js/store.js', 'js/mapcore.js', 'js/icons.js',
  'js/search.js', 'js/routing.js', 'js/overpass.js', 'js/navigation.js', 'js/drive.js', 'js/address.js', 'js/providers.js', 'js/traffic.js', 'js/uiicons.js', 'js/rank.js', 'js/vnaddr.js',
  'js/router/engine.js', 'js/router/worker.js', 'js/router/profiles.js', 'js/router/traffic-model.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'
];
const TILE_CACHE = 'vnav-tiles';
const TILE_HOSTS = ['tiles.openfreemap.org', 'server.arcgisonline.com', 'tile.opentopomap.org', 'elevation-tiles-prod'];
const MAX_TILES = 3000;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== TILE_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

let trimCount = 0;
async function trim() {
  const c = await caches.open(TILE_CACHE);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Giao diện ứng dụng: mạng trước, dự phòng bộ đệm (luôn có bản mới nhất khi online)
  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then(r => {
      const copy = r.clone();
      caches.open(VERSION).then(c => c.put(req, copy));
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
    return;
  }

  // Ô bản đồ, font, sprite: bộ đệm trước
  // (style.json / TileJSON của OpenFreeMap đổi theo phiên bản nên không lưu cố định)
  const isTile = /\.(pbf|png|jpe?g|webp)$/.test(url.pathname) || url.hostname === 'server.arcgisonline.com';
  if (isTile && TILE_HOSTS.some(h => url.href.includes(h))) {
    e.respondWith(caches.open(TILE_CACHE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) { c.put(req, r.clone()); if (++trimCount % 200 === 0) trim(); }
      return r;
    }));
  }
});
