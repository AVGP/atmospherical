/**
 * Atmospheric.al — Service Worker
 *
 * Caching strategies tuned for instant startup on slow 3G & full offline replay:
 * - Static media/icons/manifest: CacheFirst (versioned)
 * - Unhashed same-origin JS/CSS modules: StaleWhileRevalidate (0ms offline/3G load + silent updates)
 * - HTML navigations: NetworkFirst with fast offline/slow-network cache fallback
 * - AT Protocol XRPC GET API responses: StaleWhileRevalidate (bounded cache)
 * - Remote CORS avatar images: StaleWhileRevalidate (bounded cache, no blind opaque caching)
 */

const CACHE_VERSION = 'v11';
const SHELL_CACHE = `atmospherical-shell-${CACHE_VERSION}`;
const DATA_CACHE = `atmospherical-xrpc-${CACHE_VERSION}`;
const AVATAR_CACHE = `atmospherical-avatars-${CACHE_VERSION}`;

const VALID_CACHES = new Set([SHELL_CACHE, DATA_CACHE, AVATAR_CACHE]);

const MAX_DATA_ENTRIES = 120;
const MAX_AVATAR_ENTRIES = 12;
const NAV_TIMEOUT_MS = 3500;

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/components.css?v=11',
  './js/main.js?v=10',
  './js/atproto-client.js?v=10',
  './js/orbital-engine.js?v=10',
  './js/storage.js?v=10',
  './js/ui-panel.js?v=10',
  './icons/icon.svg',
  './icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => !VALID_CACHES.has(key)).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

/**
 * Trims a Cache Storage bucket to `maxEntries` to protect device storage quota.
 */
async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
}

/**
 * NetworkFirst with a timeout race for HTML documents so slow 3G doesn't stall boot.
 */
async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);

  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        cache.put('./index.html', response.clone());
      }
      return response;
    })
    .catch(() => null);

  const timeoutPromise = new Promise((resolve) =>
    setTimeout(() => resolve(null), NAV_TIMEOUT_MS)
  );

  const fastNetwork = await Promise.race([networkPromise, timeoutPromise]);
  if (fastNetwork) return fastNetwork;

  const cached = (await cache.match(request)) || (await cache.match('./index.html'));
  if (cached) return cached;

  const lateNetwork = await networkPromise;
  if (lateNetwork) return lateNetwork;

  return new Response('Offline — Atmospheric.al app shell not cached yet.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

/**
 * CacheFirst for immutable/versioned same-origin app shell static resources.
 */
async function cacheFirstStatic(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    cache.put(request, response.clone());
  }
  return response;
}

/**
 * StaleWhileRevalidate for AT Protocol XRPC reads & bounded profile avatars.
 * Allows opaque image caching ONLY when explicitly opted in (`allowOpaque: true`)
 * under a strictly bounded `StaleWhileRevalidate` cache (e.g., cdn.bsky.app avatars).
 */
async function staleWhileRevalidate(request, cacheName, maxEntries, { allowOpaque = false } = {}) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);

  const revalidate = fetch(request)
    .then(async (response) => {
      const isOkCorsOrBasic =
        response &&
        response.ok &&
        (response.type === 'basic' || response.type === 'cors');
      const isAllowedOpaque = allowOpaque && response && response.type === 'opaque';

      if (isOkCorsOrBasic || isAllowedOpaque) {
        await cache.put(request, response.clone());
        await trimCache(cacheName, maxEntries);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    return cached;
  }

  const networkResponse = await revalidate;
  if (networkResponse) return networkResponse;

  return new Response(JSON.stringify({ error: 'offline', message: 'Offline and not cached' }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isAtProtoApiRequest(url) {
  return (
    url.pathname.includes('/xrpc/') ||
    url.hostname === 'plc.directory' ||
    url.pathname.endsWith('/.well-known/did.json')
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never intercept or cache non-GET requests (POST, PUT, DELETE, etc.)
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. HTML Navigations -> NetworkFirst with timeout & offline shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  // 2. Same-origin app shell assets:
  //    - Unhashed JS/CSS modules -> StaleWhileRevalidate (0ms cache speed + background updates)
  //    - Icons & manifest -> CacheFirst
  if (url.origin === self.location.origin) {
    if (request.destination === 'script' || request.destination === 'style') {
      event.respondWith(staleWhileRevalidate(request, SHELL_CACHE, 30));
    } else {
      event.respondWith(cacheFirstStatic(request));
    }
    return;
  }

  // 3. AT Protocol XRPC API calls -> StaleWhileRevalidate
  if (isAtProtoApiRequest(url)) {
    event.respondWith(staleWhileRevalidate(request, DATA_CACHE, MAX_DATA_ENTRIES));
    return;
  }

  // 4. Cross-origin avatar images -> bounded StaleWhileRevalidate (supports non-CORS CDN avatars)
  if (request.destination === 'image') {
    event.respondWith(
      staleWhileRevalidate(request, AVATAR_CACHE, MAX_AVATAR_ENTRIES, { allowOpaque: true })
    );
  }
});
