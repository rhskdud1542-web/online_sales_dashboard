type CacheEntry = {
  expiresAt: number;
  promise: Promise<unknown>;
};

const globalCache = globalThis as typeof globalThis & {
  hoonjangReadCache?: Map<string, CacheEntry>;
};

const cache = globalCache.hoonjangReadCache ??= new Map<string, CacheEntry>();
const maxEntries = 16;
const ttlMs = 10 * 60 * 1000;

function prune(now: number) {
  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(key);
  }
  while (cache.size >= maxEntries) cache.delete(cache.keys().next().value as string);
}

export function cachedRead<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const existing = cache.get(key);
  if (existing && existing.expiresAt > now) return existing.promise as Promise<T>;

  prune(now);
  const promise = loader().catch(error => {
    if (cache.get(key)?.promise === promise) cache.delete(key);
    throw error;
  });
  cache.set(key, { expiresAt: now + ttlMs, promise });
  return promise;
}

