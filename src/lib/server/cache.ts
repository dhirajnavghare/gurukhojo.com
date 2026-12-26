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
let totalHits = 0;
let totalMisses = 0;
let searchHits = 0;
let searchMisses = 0;

function recordLookup(key: string, hit: boolean): void {
  const isSearch = key.startsWith("search:");
  if (hit) {
    totalHits += 1;
    if (isSearch) searchHits += 1;
  } else {
    totalMisses += 1;
    if (isSearch) searchMisses += 1;
  }
}

export function cacheGet<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) {
    recordLookup(key, false);
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    recordLookup(key, false);
    return null;
  }
  // Refresh insertion order (LRU behavior)
  store.delete(key);
  store.set(key, entry);
  recordLookup(key, true);
  return entry.value as T;
}

export function cacheSet<T>(key: string, value: T, ttlMs: number): void {
  if (store.has(key)) store.delete(key);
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
  const totalOps = totalHits + totalMisses;
  const searchOps = searchHits + searchMisses;
  return {
    size: store.size,
    maxEntries: MAX_ENTRIES,
    hits: totalHits,
    misses: totalMisses,
    hit_rate_pct: totalOps > 0 ? Math.round((totalHits / totalOps) * 1000) / 10 : null,
    search_hits: searchHits,
    search_misses: searchMisses,
    search_hit_rate_pct: searchOps > 0 ? Math.round((searchHits / searchOps) * 1000) / 10 : null,
  };
}

export function resetCacheStats(): void {
  totalHits = 0;
  totalMisses = 0;
  searchHits = 0;
  searchMisses = 0;
}
