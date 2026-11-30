// Keeps the app's own screens available on a weak connection.
// It NEVER stores signals, member details or anything from the database:
// only the files listed here (and the same site's static files) are cached.
const CACHE = 'nsa-shell-v3';
const SHELL = ['/', '/index.html', '/styles.css', '/config.js', '/manifest.webmanifest',
  '/js/app.js', '/js/api.js', '/js/ui.js', '/js/perf.js', '/js/public.js', '/js/member.js', '/js/admin.js', '/js/pwa.js',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/logo.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  const path = url.pathname;
  if (req.method !== 'GET' || url.origin !== location.origin || !(req.mode === 'navigate' || SHELL.includes(path))) return;
  const key = req.mode === 'navigate' ? '/' : path;
  // Network first, so a new version or a changed setting arrives immediately; saved copy only if offline.
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); }
    return res;
  }).catch(async () => (await caches.match(key)) || Response.error()));
});
