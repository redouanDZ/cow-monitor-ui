import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import fs from 'fs';
import path from 'path';

function precachePlugin() {
  return {
    name: 'bovimoove-precache-plugin',
    writeBundle(options, bundle) {
      const distFiles = [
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
        '/apple-touch-icon.png'
      ];

      // الخطوط تُقرأ من public/fonts فعلياً (لا أسماء ثابتة) حتى لا يفشل cache.addAll بسبب 404
      const fontsDir = path.resolve('public/fonts');
      if (fs.existsSync(fontsDir)) {
        for (const f of fs.readdirSync(fontsDir)) distFiles.push(`/fonts/${f}`);
      }

      for (const fileName of Object.keys(bundle)) {
        if (!fileName.endsWith('.map')) {
          distFiles.push(`/${fileName}`);
        }
      }

      const cacheVersion = `bovimoove-build-${Date.now()}`;
      const swCode = `// BOVIMOOVE Smart PWA Service Worker (Auto-Generated Precache)
const CACHE_NAME = '${cacheVersion}';
const PRECACHE_ASSETS = ${JSON.stringify(distFiles, null, 2)};

// 1. Install & Precache
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

// 2. Activate & Purge Outdated Caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : undefined))))
      .then(() => self.clients.claim())
  );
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
        .then((res) => (res && res.ok ? res : caches.match('/index.html').then((c) => c || res)))
        .catch(() => caches.match('/index.html').then((res) => res || caches.match('/offline.html')))
    );
    return;
  }

  // Static Assets: Stale-While-Revalidate (guard against caching HTML fallback responses)
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.match(req).then((cachedResponse) => {
        const fetchPromise = fetch(req)
          .then((networkResponse) => {
            const ct = networkResponse?.headers?.get('content-type') || '';
            if (networkResponse && networkResponse.ok && !ct.includes('text/html')) {
              cache.put(req, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch(() => cachedResponse || new Response('Offline', { status: 503, statusText: 'Service Unavailable' }));

        return cachedResponse || fetchPromise;
      });
    })
  );
});
`;
      const outDir = options.dir || 'dist';
      fs.writeFileSync(path.join(outDir, 'sw.js'), swCode, 'utf8');
    }
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), precachePlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-lucide';
          }
          if (id.includes('node_modules/html5-qrcode/')) {
            return 'vendor-scanner';
          }
        }
      }
    }
  },
  server: {
    host: true, // Listen on all network addresses (0.0.0.0) for testing from mobile and LAN devices
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true
      },
      '/ws': {
        target: 'ws://127.0.0.1:5000',
        ws: true
      }
    }
  }
});
