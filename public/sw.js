// BOVIMOOVE Smart PWA Service Worker
const CACHE_NAME = 'bovimoove-v2.1-precache';
const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.json',
  '/favicon.svg',
  '/bovimoove-logo.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-192-maskable.png',
  '/icon-512-maskable.png',
  '/apple-touch-icon.png',
  '/fonts/fonts.css',
  '/fonts/font-0-SLXVc1nY6HkvangtZmpQdkhzfH5lkSscQyyS4J0.woff2',
  '/fonts/font-1-SLXVc1nY6HkvangtZmpQdkhzfH5lkSscSCyS4J0.woff2',
  '/fonts/font-2-SLXVc1nY6HkvangtZmpQdkhzfH5lkSscRiyS.woff2',
  '/fonts/font-3-QGYvz_MVcBeNP4NJuktqQ4E.woff2',
  '/fonts/font-4-QGYvz_MVcBeNP4NJtEtq.woff2'
];

// 1. Install & Precache
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS);
    })
  );
  self.skipWaiting();
});

// 2. Activate & Purge Outdated Caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// 3. Stale-While-Revalidate for Assets & Network-First for Navigation
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Only cache same-origin GET requests; bypass API and WebSocket
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) {
    return;
  }

  // Navigation requests: Network first, fallback to cached index.html, then offline.html
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .catch(() => caches.match('/index.html'))
        .then((res) => res || caches.match('/offline.html'))
        .catch(() => caches.match('/offline.html'))
    );
    return;
  }

  // Static Assets: Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.match(req).then((cachedResponse) => {
        const fetchPromise = fetch(req)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(req, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => cachedResponse);

        return cachedResponse || fetchPromise;
      });
    })
  );
});
