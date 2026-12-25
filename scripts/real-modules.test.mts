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
  hmacSha256Hex,
  generateOtpCode,
  b64urlEncode,
  b64urlDecode,
  sha256Hex,
  VALID_ROLES,
} from "../src/lib/server/auth-crypto.ts";
import {
  applyExplorationSlot,
  calculateCompletenessScore,
  canReopenLead,
  computeRetryBackoffSeconds,
  detectMagicBytes,
  haversineKm,
  isOverlappingBusySlot,
  isValidLeadTransition,
  parsePreferredTiming,
} from "../src/lib/server/matching-utils.ts";
import { buildCursorEnvelope, parsePagination } from "../src/lib/server/pagination.ts";
import { resolveAppEnv } from "../src/lib/env.ts";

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
  assert.notEqual(hashOtp(otp, "salt1", "secretA"), hashOtp(otp, "salt1", "secretB"));
  assert.notEqual(hashOtp(otp, "salt1", "secretA"), hashOtp(otp, "salt1"));
  assert.equal(hmacSha256Hex("9876543210", "k1").length, 64);
  assert.notEqual(hmacSha256Hex("9876543210", "k1"), sha256Hex("9876543210"));

  const encoded = b64urlEncode('{"alg":"HS256","role":"STUDENT+1"}');
  assert.equal(encoded.includes("="), false);
  assert.equal(b64urlDecode(encoded), '{"alg":"HS256","role":"STUDENT+1"}');
  assert.equal(sha256Hex("abc").length, 64);
  assert.equal(VALID_ROLES.has("MAIN_ADMIN"), true);
  assert.equal(VALID_ROLES.has("SUPER_ROOT" as never), false);
});

test("src/lib/server/matching-utils.ts: haversine, timing, exploration, transitions, reopen, magic bytes, completeness", () => {
  // Nagpur Dharampeth -> Sitabuldi (~2 km)
  const d = haversineKm(21.1458, 79.0604, 21.1466, 79.0825);
  assert.ok(d > 1.5 && d < 3.0, `Expected ~2.3km, got ${d}`);

  const p1 = parsePreferredTiming("Sat 4 PM - 6 PM");
  assert.deepEqual(p1, { dayOfWeek: 6, start: "16:00:00", end: "18:00:00" });
  const p2 = parsePreferredTiming("16:30-17:30");
  assert.deepEqual(p2, { dayOfWeek: null, start: "16:30:00", end: "17:30:00" });
  assert.equal(parsePreferredTiming("Evening")?.start, "17:00:00");
  assert.equal(parsePreferredTiming("invalid"), null);

  assert.equal(
    isOverlappingBusySlot(p1, [{ day_of_week: 6, slot_start: "17:00:00", slot_end: "19:00:00" }]),
    true
  );
  assert.equal(
    isOverlappingBusySlot(p1, [{ day_of_week: 1, slot_start: "17:00:00", slot_end: "19:00:00" }]),
    false
  );
  assert.equal(
    isOverlappingBusySlot(p1, [{ day_of_week: null, slot_start: "10:00:00", slot_end: "12:00:00" }]),
    false
  );

  // Exploration slot replaces slot 5 with newcomer (< 5 assignments)
  const pool = ["t1", "t2", "t3", "t4", "t5", "tNew"].map((id) => ({ tutor_id: id }));
  const counts = new Map([["t1", 10], ["t2", 12], ["t3", 8], ["t4", 9], ["t5", 7], ["tNew", 1]]);
  const explored = applyExplorationSlot(pool.slice(0, 5), pool, counts, () => 0);
  assert.equal(explored.length, 5);
  assert.equal(explored[4].tutor_id, "tNew");

  assert.equal(isValidLeadTransition("ACCEPTED", "DEMO_SCHEDULED", false), true);
  assert.equal(isValidLeadTransition("CONVERTED", "DEMO_SCHEDULED", false), false);
  assert.equal(isValidLeadTransition("CLOSED", "DEMO_SCHEDULED", true), true);

  const now = Date.now();
  assert.equal(canReopenLead(new Date(now - 2 * 86400_000), true, now), true);
  assert.equal(canReopenLead(new Date(now - 8 * 86400_000), true, now), false);
  assert.equal(canReopenLead(new Date(now - 2 * 86400_000), false, now), false);

  assert.equal(computeRetryBackoffSeconds(1), 30);
  assert.equal(computeRetryBackoffSeconds(2), 120);
  assert.equal(computeRetryBackoffSeconds(3), 600);
  assert.equal(computeRetryBackoffSeconds(4), null);

  assert.equal(detectMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(detectMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])), "image/png");
  assert.equal(detectMagicBytes(Buffer.from("%PDF-1.7")), "application/pdf");
  assert.equal(detectMagicBytes(Buffer.from("MZ\x90\x00")), null);

  assert.equal(
    calculateCompletenessScore({
      bio: "Experienced Physics tutor",
      yearsExperience: 5,
      photoS3Key: "photos/1.jpg",
      stream: "Science",
      subjectCount: 2,
      teachingMode: "BOTH",
      classType: "SINGLE",
      serviceAreaCount: 2,
      govIdCount: 1,
      eduDocCount: 1,
      subjectQualDocCount: 2,
    }),
    100
  );
  // Missing 1 subject qualification doc drops Step 4 from 25 -> 0
  assert.equal(
    calculateCompletenessScore({
      bio: "Experienced Physics tutor",
      yearsExperience: 5,
      photoS3Key: "photos/1.jpg",
      stream: "Science",
      subjectCount: 2,
      teachingMode: "BOTH",
      classType: "SINGLE",
      serviceAreaCount: 2,
      govIdCount: 1,
      eduDocCount: 1,
      subjectQualDocCount: 1,
    }),
    75
  );
});

test("src/lib/server/pagination.ts: cursor limit clamp and envelope", () => {
  const sp = new URLSearchParams("limit=500&cursor=01950000-0000-7000-8000-000000000001");
  const parsed = parsePagination(sp);
  assert.equal(parsed.limit, 100);
  assert.equal(parsed.cursor, "01950000-0000-7000-8000-000000000001");

  const env = buildCursorEnvelope([{ id: "a" }, { id: "b" }, { id: "c" }], 2, 10);
  assert.equal(env.data.length, 2);
  assert.equal(env.next_cursor, "b");
  assert.equal(env.total_count, 10);
});

test("src/lib/env.ts: explicit APP_ENV overrides NODE_ENV=production & infers qa/staging URLs", () => {
  assert.equal(resolveAppEnv({ APP_ENV: "staging", NODE_ENV: "production" }), "staging");
  assert.equal(resolveAppEnv({ NEXT_PUBLIC_APP_ENV: "qa", NODE_ENV: "production" }), "staging");
  assert.equal(resolveAppEnv({ APP_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://qa.gurukhojo.com" }), "production");
  assert.equal(resolveAppEnv({ NEXT_PUBLIC_SITE_URL: "https://qa.gurukhojo.com", NODE_ENV: "production" }), "staging");
  assert.equal(resolveAppEnv({ NEXT_PUBLIC_SITE_URL: "https://staging.gurukhojo.com", NODE_ENV: "production" }), "staging");
  assert.equal(resolveAppEnv({ NEXT_PUBLIC_SITE_URL: "http://localhost:3000", NODE_ENV: "production" }), "development");
  assert.equal(resolveAppEnv({ NEXT_PUBLIC_SITE_URL: "https://gurukhojo.com", NODE_ENV: "production" }), "production");
  assert.equal(resolveAppEnv({ NODE_ENV: "development" }), "development");
  assert.equal(resolveAppEnv({ NODE_ENV: "production" }), "production");
});
