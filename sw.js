// Service worker: the app opens instantly and works offline.
// Bump VERSION whenever any file of the app changes: open copies of the app
// then update themselves and reload, with nothing to click.
const VERSION = 'marzenia-v15';
const FILES = [
  './',
  './index.html',
  './css/style.css',
  './js/i18n.js',
  './js/app.js',
  './js/motifs.js',
  './js/party.js',
  './js/translate.js',
  './js/vendor/secp256k1.js',
  './js/sync.js',
  './manifest.webmanifest',
  './favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fonts/eb-garamond-latin-400-normal.woff2',
  './fonts/eb-garamond-latin-ext-400-normal.woff2',
  './fonts/eb-garamond-latin-400-italic.woff2',
  './fonts/eb-garamond-latin-ext-400-italic.woff2',
  './fonts/eb-garamond-latin-500-normal.woff2',
  './fonts/eb-garamond-latin-ext-500-normal.woff2',
  './fonts/eb-garamond-latin-600-normal.woff2',
  './fonts/eb-garamond-latin-ext-600-normal.woff2',
  './fonts/vazirmatn-arabic.woff2',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the browser's HTTP cache, so the new version gets fresh files
  // (GitHub Pages lets browsers keep files for 10 minutes).
  event.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  const ready = (async () => {
    const keys = await caches.keys();
    const old = keys.filter((k) => k !== VERSION);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    return old.length > 0; // an update, not the first visit
  })();
  event.waitUntil(ready);
  // After an update, reload pages still running the previous version (everything is saved
  // as you go). Never on the first visit: that page is already current.
  // Not awaited inside waitUntil: the reload needs this worker to be active first.
  ready
    .then((updated) => (updated ? self.clients.matchAll({ type: 'window' }) : []))
    .then((windows) => windows.forEach((w) => w.navigate(w.url).catch(() => {})));
});

// Everything comes from the cache first (the list itself lives in the link, after #,
// so one cached index.html serves every list). Unknown files are fetched and cached.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const key = request.mode === 'navigate' ? './index.html' : request;
    const cached = await cache.match(key, { ignoreSearch: request.mode === 'navigate' });
    if (cached) return cached;
    try {
      const res = await fetch(request);
      if (res.ok && request.mode !== 'navigate') cache.put(request, res.clone());
      return res;
    } catch {
      return (await cache.match('./index.html')) || Response.error();
    }
  })());
});
