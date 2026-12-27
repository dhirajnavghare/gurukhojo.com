/**
 * Lightweight bounded in-memory sliding-window rate limiter (backpressure).
 * Isolates IP-keyed buckets from account/user-keyed buckets so cycling spoofed IPs
 * cannot evict active account lockout windows.
 */

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_KEYS_PER_POOL = 5000;
const ipBuckets = new Map<string, Bucket>();
const accountBuckets = new Map<string, Bucket>();

function isIpScopedKey(key: string): boolean {
  return (
    key.includes("_ip:") ||
    key.includes(":ip:") ||
    key.startsWith("mcp:") ||
    key.startsWith("search:") ||
    key.startsWith("nearest_area:") ||
    key.startsWith("ip:")
  );
}

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSecs: number } {
  const buckets = isIpScopedKey(key) ? ipBuckets : accountBuckets;
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || now >= existing.resetAt) {
    if (buckets.size >= MAX_KEYS_PER_POOL) {
      // Evict expired first, otherwise drop oldest entry within the SAME pool only.
      for (const [k, v] of buckets) {
        if (now >= v.resetAt) buckets.delete(k);
        if (buckets.size < MAX_KEYS_PER_POOL * 0.9) break;
      }
      if (buckets.size >= MAX_KEYS_PER_POOL) {
        const oldest = buckets.keys().next().value;
        if (oldest !== undefined) buckets.delete(oldest);
      }
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: Math.max(0, limit - 1), retryAfterSecs: 0 };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSecs: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSecs: 0,
  };
}
