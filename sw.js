/* Offline-Cache: immer zuerst das Netz (damit Änderungen sofort ankommen), bei Funkloch der Cache */
const CACHE = 'schatzsuche-v14';
const FILES = ['./', 'index.html', 'css/style.css', 'js/common.js', 'js/player.js', 'vendor/jsQR.js', 'plan.html', 'js/plan.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'manifest.json', 'icon.svg', 'hunt.json'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
