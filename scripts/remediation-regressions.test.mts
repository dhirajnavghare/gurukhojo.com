import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

test("rate-limit isolates IP-scoped privacy, nearest-area, and search-detail keys", async () => {
  const { checkRateLimit } = await import("../src/lib/server/rate-limit.ts");
  assert.match(read("src/app/api/v1/privacy/[type]/route.ts"), /privacy_ip:/);
  assert.match(read("src/app/api/v1/search/nearest-area/route.ts"), /nearest_area_ip:/);
  assert.match(read("src/app/api/v1/search/tutors/[id]/route.ts"), /search_detail_ip:/);

  const src = read("src/lib/server/rate-limit.ts");
  assert.match(src, /_ip:/);
  assert.match(src, /:ip:/);
  assert.match(src, /nearest_area:/);

  // Runtime isolation check: flooding IP pools must not evict account-scoped buckets
  const acctKey = `remediation_acct_${Date.now()}`;
  const first = checkRateLimit(acctKey, 1, 60_000);
  assert.equal(first.allowed, true);
  for (let i = 0; i < 5200; i++) {
    const prefix = i % 3 === 0 ? "privacy_ip" : i % 3 === 1 ? "nearest_area_ip" : "search_detail_ip";
    checkRateLimit(`${prefix}:203.0.113.${i % 250}:${i}`, 5, 60_000);
  }
  const blocked = checkRateLimit(acctKey, 1, 60_000);
  assert.equal(blocked.allowed, false, "IP-scoped flood must not evict account lockout bucket");
});

test("tutor suspend/reinstate keeps FOR UPDATE row lock across all mutations", () => {
  const src = read("src/app/api/v1/admin/tutors/[id]/suspend/route.ts");
  const commitIdx = src.indexOf("await conn.commit()");
  assert.ok(commitIdx > 0, "Expected explicit transaction commit");
  const txBody = src.slice(0, commitIdx);
  assert.match(txBody, /FOR UPDATE/);
  assert.match(txBody, /RESET_PENALTY/);
  assert.match(txBody, /MARK_BUSY/);
  assert.match(txBody, /SUSPEND/);
  assert.match(txBody, /REINSTATE/);
});

test("jobs.ts and lead-engine.ts protect abuse-flagged and reopened leads", () => {
  const jobs = read("src/lib/server/jobs.ts");
  const engine = read("src/lib/server/lead-engine.ts");
  assert.match(jobs, /\[ABUSE_FLAGGED:/);
  assert.match(jobs, /COALESCE\(reopened_at,\s*created_at\)/);
  assert.match(engine, /\[ABUSE_FLAGGED:/);
});

test("admin KPI and leads endpoints rely on escalated_at column", () => {
  const kpi = read("src/app/api/v1/admin/kpi/route.ts");
  const leads = read("src/app/api/v1/admin/leads/route.ts");
  const adminPage = read("src/app/admin/page.tsx");
  assert.match(kpi, /escalated_at IS NOT NULL/);
  assert.match(leads, /escalated_at/);
  assert.match(adminPage, /escalated_at/);
});

test("admin verification queue gates mutating actions to MAIN_ADMIN", () => {
  const page = read("src/app/admin/verification/page.tsx");
  assert.match(page, /MAIN_ADMIN/);
});

test("bounded JSON helper used on password reset/forgot, cron, and privacy routes", () => {
  for (const rel of [
    "src/app/api/v1/auth/password/forgot/route.ts",
    "src/app/api/v1/auth/password/reset/route.ts",
    "src/app/api/v1/cron/run/route.ts",
    "src/app/api/v1/privacy/[type]/route.ts",
  ]) {
    const src = read(rel);
    assert.match(src, /readBoundedJson/, `${rel} should use readBoundedJson`);
    assert.doesNotMatch(src, /req\.json\(/, `${rel} should not call unbounded req.json()`);
  }
});

test("buildPageMetadata emits complete Open Graph and Twitter image tags", async () => {
  const { buildPageMetadata } = await import("../src/lib/seo.ts");
  const meta = buildPageMetadata({
    title: "Test Page",
    description: "Test description",
    path: "/test",
  });
  assert.equal(meta.alternates?.canonical, "/test");
  const og = meta.openGraph as Record<string, unknown>;
  assert.equal(og?.type, "website");
  assert.equal(og?.locale, "en_IN");
  assert.equal(og?.siteName, "GuruKhojo");
  assert.equal(og?.url, "/test");
  assert.ok(Array.isArray(og?.images) && og.images.length > 0);
  const tw = meta.twitter as Record<string, unknown>;
  assert.equal(tw?.card, "summary");
  assert.ok(Array.isArray(tw?.images) && tw.images.length > 0);
});

test("migration 018_perf_indexes.sql is strictly additive and non-destructive", () => {
  const sql = read("database/mysql/migrations/018_perf_indexes.sql");
  assert.doesNotMatch(sql, /\bDROP\b|\bTRUNCATE\b|\bDELETE\b|\bUPDATE\b/i);
  const idxMatches = sql.match(/CREATE INDEX|ADD INDEX/gi) ?? [];
  assert.equal(idxMatches.length, 12, "Expected 12 additive performance indexes in 018_perf_indexes.sql");
});
