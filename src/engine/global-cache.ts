export const GLOBAL_CACHE_PREFIX = 'trickcal-';

export interface GlobalCacheStats {
  supported: boolean;
  entries: number;
  mediaEntries: number;
  dataEntries: number;
  assetEntries: number;
  usageBytes?: number;
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | undefined;

export function registerGlobalCache(baseUrl = '/trickcal/'): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!registrationPromise) {
    const scope = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
    registrationPromise = navigator.serviceWorker
      .register(scope + 'sw.js', {scope})
      .catch(() => null);
  }
  return registrationPromise;
}

export async function getGlobalCacheStats(): Promise<GlobalCacheStats> {
  if (typeof caches === 'undefined') {
    return {supported: false, entries: 0, mediaEntries: 0, dataEntries: 0, assetEntries: 0};
  }
  try {
    const names = (await caches.keys()).filter(name => name.startsWith(GLOBAL_CACHE_PREFIX));
    let mediaEntries = 0;
    let dataEntries = 0;
    let assetEntries = 0;
    await Promise.all(
      names.map(async name => {
        const cache = await caches.open(name);
        const count = (await cache.keys()).length;
        if (name.startsWith('trickcal-media-')) mediaEntries += count;
        else if (name.startsWith('trickcal-data-')) dataEntries += count;
        else if (name.startsWith('trickcal-assets-')) assetEntries += count;
      }),
    );
    let usageBytes: number | undefined;
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (typeof estimate?.usage === 'number' && Number.isFinite(estimate.usage)) {
        usageBytes = estimate.usage;
      }
    } catch {
      // Storage estimate may be unavailable in private windows.
    }
    return {
      supported: true,
      entries: mediaEntries + dataEntries + assetEntries,
      mediaEntries,
      dataEntries,
      assetEntries,
      usageBytes,
    };
  } catch {
    return {supported: false, entries: 0, mediaEntries: 0, dataEntries: 0, assetEntries: 0};
  }
}

export async function clearGlobalCaches(): Promise<number> {
  if (typeof caches === 'undefined') return 0;
  try {
    const names = (await caches.keys()).filter(name => name.startsWith(GLOBAL_CACHE_PREFIX));
    await Promise.all(names.map(name => caches.delete(name)));
    return names.length;
  } catch {
    return 0;
  }
}
