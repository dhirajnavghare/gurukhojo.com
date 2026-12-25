import test from "node:test";
import assert from "node:assert/strict";
import { computeCompositeScore, GSTIN_REGEX } from "../src/lib/types.ts";
import {
  cacheGet,
  cacheSet,
  cacheInvalidatePrefix,
  cacheStats,
} from "../src/lib/server/cache.ts";
import { checkRateLimit } from "../src/lib/server/rate-limit.ts";
import {
  safeEqual,
  sanitizeRedirectPath,
  hashOtp,
  generateOtpCode,
  b64urlEncode,
  b64urlDecode,
  sha256Hex,
  VALID_ROLES,
} from "../src/lib/server/auth-crypto.ts";

test("src/lib/types.ts: GSTIN_REGEX and computeCompositeScore", () => {
  assert.equal(GSTIN_REGEX.test("27AABCU9603R1ZM"), true);
  assert.equal(GSTIN_REGEX.test("BAD"), false);
  assert.equal(computeCompositeScore(100, 100, 100, 0, false), 100);
  assert.equal(computeCompositeScore(100, 100, 100, 0, true), 50);
  assert.equal(computeCompositeScore(100, 100, 100, null, false), 92.5);
  assert.equal(computeCompositeScore(0, 0, 0, 99, false), 0.2);
});

test("src/lib/server/cache.ts: set, get, hit/LRU, expiry, prefix invalidation", async () => {
  cacheInvalidatePrefix("ut:");
  assert.equal(cacheGet("ut:missing"), null);
  cacheSet("ut:a", { ok: 1 }, 5000);
  cacheSet("ut:b", { ok: 2 }, 5000);
  assert.deepEqual(cacheGet("ut:a"), { ok: 1 });
  assert.ok(cacheStats().size >= 2);
  assert.equal(cacheInvalidatePrefix("ut:"), 2);
  assert.equal(cacheGet("ut:a"), null);

  cacheSet("ut:exp", "temp", 10);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(cacheGet("ut:exp"), null);
});

test("src/lib/server/rate-limit.ts: allows within limit, blocks overflow, resets window", async () => {
  const key = `ut_rl_${Date.now()}`;
  const r1 = checkRateLimit(key, 2, 100);
  const r2 = checkRateLimit(key, 2, 100);
  const r3 = checkRateLimit(key, 2, 100);
  assert.equal(r1.allowed, true);
  assert.equal(r1.remaining, 1);
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);
  assert.equal(r3.allowed, false);
  assert.ok(r3.retryAfterSecs >= 1);

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(checkRateLimit(key, 2, 100).allowed, true);
});

test("src/lib/server/auth-crypto.ts: safeEqual, sanitizeRedirectPath, hashOtp, generateOtpCode, b64url, roles", () => {
  assert.equal(safeEqual("abc123", "abc123"), true);
  assert.equal(safeEqual("abc123", "abc124"), false);
  assert.equal(safeEqual("short", "muchlonger"), false);

  assert.equal(sanitizeRedirectPath("/admin/leads"), "/admin/leads");
  assert.equal(sanitizeRedirectPath("//evil.com"), "/");
  assert.equal(sanitizeRedirectPath("https://evil.com"), "/");
  assert.equal(sanitizeRedirectPath("/\\evil.com"), "/");
  assert.equal(sanitizeRedirectPath(null), "/");

  const otp = generateOtpCode();
  assert.match(otp, /^\d{6}$/);
  assert.equal(hashOtp(otp, "salt1"), hashOtp(otp, "salt1"));
  assert.notEqual(hashOtp(otp, "salt1"), hashOtp(otp, "salt2"));

  const encoded = b64urlEncode('{"alg":"HS256","role":"STUDENT+1"}');
  assert.equal(encoded.includes("="), false);
  assert.equal(b64urlDecode(encoded), '{"alg":"HS256","role":"STUDENT+1"}');
  assert.equal(sha256Hex("abc").length, 64);
  assert.equal(VALID_ROLES.has("MAIN_ADMIN"), true);
  assert.equal(VALID_ROLES.has("SUPER_ROOT" as never), false);
});
