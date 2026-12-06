// Service worker: the app works offline and opens instantly.
// Bump VERSION whenever files in public/ change.
const VERSION = 'marzenia-v2';
const SHELL = [
  '/',
  '/index.html',
  '/css/style.css',
  '/js/app.js',
  '/js/music.js',
  '/js/tree.js',
  '/manifest.webmanifest',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/apple-touch-icon.png',
  '/fonts/eb-garamond-latin-400-normal.woff2',
  '/fonts/eb-garamond-latin-ext-400-normal.woff2',
  '/fonts/eb-garamond-latin-400-italic.woff2',
  '/fonts/eb-garamond-latin-ext-400-italic.woff2',
  '/fonts/eb-garamond-latin-500-normal.woff2',
  '/fonts/eb-garamond-latin-ext-500-normal.woff2',
  '/fonts/eb-garamond-latin-600-normal.woff2',
  '/fonts/eb-garamond-latin-ext-600-normal.woff2',
];
const STATIC = VERSION + '-static';
const DATA = 'marzenia-data'; // last seen lists, kept across versions

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(SHELL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== STATIC && k !== DATA).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

// Pages: network first (fresh app), the cached shell when offline.
async function page(request) {
  try {
    const res = await Promise.race([fetch(request), timeout(4000)]);
    if (res.ok) {
      const c = await caches.open(STATIC);
      c.put('/index.html', res.clone());
    }
    return res;
  } catch {
    return (await caches.match('/index.html')) || Response.error();
  }
}

// Lists: network first; offline, the last saved copy, marked as such.
async function data(request) {
  const c = await caches.open(DATA);
  try {
    const res = await fetch(request);
    if (res.ok) c.put(request, res.clone());
    return res;
  } catch {
    const cached = await c.match(request);
    if (!cached) throw new Error('offline');
    const headers = new Headers(cached.headers);
    headers.set('X-From-Cache', '1');
    return new Response(cached.body, { status: 200, headers });
  }
}

// Everything else (css, js, fonts, icons): from cache, refreshed in the background.
async function asset(request, event) {
  const c = await caches.open(STATIC);
  const cached = await c.match(request);
  const fresh = fetch(request).then((res) => {
    if (res.ok) c.put(request, res.clone());
    return res;
  });
  if (cached) {
    event.waitUntil(fresh.catch(() => {}));
    return cached;
  }
  return fresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) event.respondWith(data(request));
  else if (request.mode === 'navigate') event.respondWith(page(request));
  else event.respondWith(asset(request, event));
});
