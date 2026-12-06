// Service worker: the app opens instantly and works offline.
// Bump VERSION whenever any file of the app changes.
const VERSION = 'marzenia-v3';
const FILES = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/music.js',
  './js/tree.js',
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
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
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
