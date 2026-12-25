/**
 * Bounded in-memory Cache-Aside helper (System Design Primer: Caching + Eviction).
 * Designed for Hostinger shared hosting (zero Redis required, hard entry cap prevents OOM).
 *
 * Trade-off: per-instance cache (eventual consistency up to TTL). Safe for public
 * read-heavy catalog/search data; NEVER used for auth sessions or lead acceptance claims.
 */

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const MAX_ENTRIES = 200;
const store = new Map<string, CacheEntry<unknown>>();

export function cacheGet<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  // Refresh insertion order (LRU behavior)
  store.delete(key);
  store.set(key, entry);
  return entry.value as T;
}

export function cacheSet<T>(key: string, value: T, ttlMs: number): void {
  if (store.size >= MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey !== undefined) store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
}

export function cacheInvalidatePrefix(prefix: string): number {
  let removed = 0;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
      removed += 1;
    }
  }
  return removed;
}

export function cacheStats() {
  return { size: store.size, maxEntries: MAX_ENTRIES };
}
