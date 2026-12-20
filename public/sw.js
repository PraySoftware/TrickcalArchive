/* Trickcal Storyteller global cross-page CacheStorage Service Worker. */
const BUILD_VERSION = '__BUILD_VERSION__';
const BASE_PATH = '__BASE_PATH__'.startsWith('/')
  ? '__BASE_PATH__'
  : new URL(self.registration.scope).pathname;
const VERSION_TAG = BUILD_VERSION.includes('__') ? 'dev' : BUILD_VERSION;
const DATA_CACHE = 'trickcal-data-' + VERSION_TAG;
const MEDIA_CACHE = 'trickcal-media-v1';
const ASSET_CACHE = 'trickcal-assets-' + VERSION_TAG;
const MAX_MEDIA_ENTRIES = 4500;
const PRUNE_MEDIA_BATCH = 500;

let mediaWritesSinceCheck = 0;

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.map(name => {
          if (
            (name.startsWith('trickcal-data-') && name !== DATA_CACHE) ||
            (name.startsWith('trickcal-assets-') && name !== ASSET_CACHE)
          ) {
            return caches.delete(name);
          }
          return Promise.resolve(false);
        }),
      );
      await self.clients.claim();
    })(),
  );
});

function isCacheableResponse(response) {
  if (!response || response.status !== 200) return false;
  if (response.type !== 'basic' && response.type !== 'cors') return false;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) return false;
  return true;
}

async function pruneMediaCacheIfNeeded(cache) {
  mediaWritesSinceCheck++;
  if (mediaWritesSinceCheck < 50) return;
  mediaWritesSinceCheck = 0;
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_MEDIA_ENTRIES) {
      const toRemove = keys.slice(0, Math.max(PRUNE_MEDIA_BATCH, keys.length - MAX_MEDIA_ENTRIES));
      await Promise.all(toRemove.map(k => cache.delete(k)));
    }
  } catch {
    // Ignore storage cleanup errors.
  }
}

async function cacheFirst(cacheName, request, event, isMedia) {
  const cacheKey = new Request(request.url, {method: 'GET'});
  try {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    const response = await fetch(request);
    if (isCacheableResponse(response)) {
      const copy = response.clone();
      event.waitUntil(
        cache
          .put(cacheKey, copy)
          .then(() => (isMedia ? pruneMediaCacheIfNeeded(cache) : undefined))
          .catch(() => {}),
      );
    }
    return response;
  } catch {
    return fetch(request);
  }
}

async function networkFirst(cacheName, request, event) {
  const cacheKey = new Request(request.url, {method: 'GET'});
  try {
    const response = await fetch(request);
    if (isCacheableResponse(response)) {
      const copy = response.clone();
      event.waitUntil(
        caches
          .open(cacheName)
          .then(cache => cache.put(cacheKey, copy))
          .catch(() => {}),
      );
    }
    return response;
  } catch {
    const cache = await caches.open(cacheName);
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
    throw new Error('Network unavailable and not cached');
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.headers.has('Range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const path = url.pathname;
  if (!path.startsWith(BASE_PATH)) return;

  const rel = path.slice(BASE_PATH.length);
  if (rel.startsWith('@') || rel.startsWith('src/') || rel.startsWith('node_modules/')) return;

  if (rel.startsWith('media/')) {
    event.respondWith(cacheFirst(MEDIA_CACHE, request, event, true));
    return;
  }

  if (rel.startsWith('assets/')) {
    event.respondWith(cacheFirst(ASSET_CACHE, request, event, false));
    return;
  }

  // Vite keeps the same build identifier while the theater pack is regenerated.
  if (rel === 'data/test-catalog.json' ||
      (VERSION_TAG === 'dev' && (rel === 'data/story-ui.json' || rel === 'data/story-prefabs.json'))) {
    event.respondWith(networkFirst(DATA_CACHE, request, event));
    return;
  }

  if (rel.startsWith('data/')) {
    event.respondWith(cacheFirst(DATA_CACHE, request, event, false));
    return;
  }
});
