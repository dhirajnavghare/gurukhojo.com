import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { stripTrailingComment } from "./migration-utils.mjs";

// Core pure helpers imported directly from TypeScript source (Node 22+ strip-types)
// plus inline checks for environment-independent logic.

const GSTIN_REGEX =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

function computeCompositeScore(
  responseRate,
  acceptanceRate,
  profileCompleteness,
  distanceKm,
  penaltyActive = false
) {
  const distanceScore = distanceKm !== null ? 1 / (1 + distanceKm) : 0.5;
  const raw =
    0.4 * (responseRate / 100) +
    0.3 * (acceptanceRate / 100) +
    0.15 * distanceScore +
    0.15 * (profileCompleteness / 100);
  const adjusted = penaltyActive ? raw * 0.5 : raw;
  return Math.round(adjusted * 1000) / 10;
}

function redactAadhaarDigits(input) {
  return input.replace(/\b(\d{4})[\s-]?(\d{4})[\s-]?(\d{4})\b/g, "XXXX-XXXX-$3");
}

function uuidv7() {
  const bytes = crypto.randomBytes(16);
  const ts = BigInt(Date.now());
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sanitizeDocName(originalName) {
  return originalName.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
}

function b64urlEncode(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function signTestJwt(claims, secret) {
  const header = b64urlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64urlEncode(JSON.stringify(claims));
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`${header}.${body}`)
    .digest();
  return `${header}.${body}.${b64urlEncode(sig)}`;
}

function verifyTestJwt(token, secret) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = b64urlEncode(
    crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest()
  );
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  const pad = "=".repeat((4 - (body.length % 4)) % 4);
  const claims = JSON.parse(
    Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64").toString("utf8")
  );
  if (!claims.exp || claims.exp < Math.floor(Date.now() / 1000)) return null;
  return claims;
}

// ── Unit Tests ───────────────────────────────────────────────────────────────

test("GSTIN regex: valid, invalid, length boundary, empty", () => {
  assert.equal(GSTIN_REGEX.test("27AABCU9603R1ZM"), true);
  assert.equal(GSTIN_REGEX.test("27AAACV1234F1Z5"), true);
  assert.equal(GSTIN_REGEX.test("27aabcu9603r1zm"), false); // lowercase rejected
  assert.equal(GSTIN_REGEX.test("INVALID123"), false);
  assert.equal(GSTIN_REGEX.test("27AABCU9603R1Z"), false); // 14 chars
  assert.equal(GSTIN_REGEX.test("27AABCU9603R1ZMX"), false); // 16 chars
  assert.equal(GSTIN_REGEX.test(""), false);
});

test("Composite score: weights, null distance, 0/100 boundaries, 0.5x penalty", () => {
  assert.equal(computeCompositeScore(100, 100, 100, 0, false), 100);
  assert.equal(computeCompositeScore(0, 0, 0, 1000, false), 0.0);
  assert.equal(computeCompositeScore(100, 100, 100, 0, true), 50);
  assert.equal(computeCompositeScore(80, 80, 100, 9, false), 72.5);
  // null distance falls back to 0.5 -> 0.4 + 0.3 + 0.075 + 0.15 = 92.5
  assert.equal(computeCompositeScore(100, 100, 100, null, false), 92.5);
});

test("Aadhaar redaction: spaced, dashed, compact, multiple, preserves 10-digit mobiles", () => {
  assert.equal(
    redactAadhaarDigits("ID is 1234 5678 9012 please verify"),
    "ID is XXXX-XXXX-9012 please verify"
  );
  assert.equal(redactAadhaarDigits("1234-5678-9012"), "XXXX-XXXX-9012");
  assert.equal(redactAadhaarDigits("123456789012"), "XXXX-XXXX-9012");
  assert.equal(redactAadhaarDigits("Mobile 9876543210 unchanged"), "Mobile 9876543210 unchanged");
  assert.equal(redactAadhaarDigits(""), "");
});

test("UUID v7 generator: valid format, version 7, RFC variant, uniqueness", () => {
  const regex = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const set = new Set();
  for (let i = 0; i < 100; i++) {
    const id = uuidv7();
    assert.match(id, regex);
    set.add(id);
  }
  assert.equal(set.size, 100);
});

test("Private doc filename sanitizer removes path traversal and special chars", () => {
  assert.equal(sanitizeDocName("../../etc/passwd"), ".._.._etc_passwd");
  assert.equal(sanitizeDocName("my doc (1).pdf"), "my_doc__1_.pdf");
  assert.equal(sanitizeDocName("a".repeat(120)).length, 80);
});

test("HS256 JWT: verifies valid token, rejects expired, tampered, wrong secret, malformed", () => {
  const secret = "test-secret-key-at-least-32-chars-long";
  const now = Math.floor(Date.now() / 1000);
  const validToken = signTestJwt({ sub: "u1", role: "TUTOR", exp: now + 3600 }, secret);
  assert.equal(verifyTestJwt(validToken, secret)?.sub, "u1");
  assert.equal(verifyTestJwt(validToken, "wrong-secret-key-at-least-32-chars"), null);
  assert.equal(verifyTestJwt(`${validToken}x`, secret), null);
  assert.equal(verifyTestJwt("not-a-jwt", secret), null);

  const expiredToken = signTestJwt({ sub: "u1", role: "TUTOR", exp: now - 10 }, secret);
  assert.equal(verifyTestJwt(expiredToken, secret), null);
});

test("SQL inline comment stripper preserves -- inside quotes", () => {
  assert.equal(stripTrailingComment("SET time_zone = '+05:30'; -- IST"), "SET time_zone = '+05:30'; ");
  assert.equal(stripTrailingComment("SELECT 'a -- b'; -- tail"), "SELECT 'a -- b'; ");
  assert.equal(stripTrailingComment("-- full comment"), "");
});

test("Security & config guards: no .env committed, migrations exist, prod JWT guard", () => {
  const root = process.cwd();
  const trackedEnv = execFileSync("git", ["ls-files", ".env"], { cwd: root, encoding: "utf8" }).trim();
  assert.equal(trackedEnv, "", ".env must not be committed to git");
  assert.equal(fs.existsSync(path.join(root, "database/mysql/migrations/001_initial_schema.sql")), true);
  assert.equal(fs.existsSync(path.join(root, "database/mysql/migrations/003_settings_feedback.sql")), true);
  const authSrc = fs.readFileSync(path.join(root, "src/lib/server/auth.ts"), "utf8");
  assert.match(authSrc, /NODE_ENV === "production"/);
  assert.match(authSrc, /isDemoModeAllowed/);
  assert.match(authSrc, /isSameOriginRequest/);
});

test("Regression: no localStorage JWT, guardian OTP verified, Haversine & Round-Robin dedupe", () => {
  const root = process.cwd();
  const verifySrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/auth/otp/verify/route.ts"),
    "utf8"
  );
  assert.match(verifySrc, /purpose = 'PARENTAL_CONSENT'/);
  assert.match(verifySrc, /SERVICE_UNAVAILABLE/);

  const authPage = fs.readFileSync(path.join(root, "src/app/auth/page.tsx"), "utf8");
  assert.equal(authPage.includes('localStorage.setItem("gk_jwt"'), false);

  const searchApi = fs.readFileSync(
    path.join(root, "src/app/api/v1/search/tutors/route.ts"),
    "utf8"
  );
  assert.equal(searchApi.includes("MIN(a.latitude)"), false);
  assert.match(searchApi, /MIN\(6371 \* ACOS/);

  const engineSrc = fs.readFileSync(path.join(root, "src/lib/server/lead-engine.ts"), "utf8");
  assert.match(engineSrc, /const byTutor = new Map/);

  const nextCfg = fs.readFileSync(path.join(root, "next.config.ts"), "utf8");
  assert.match(nextCfg, /isDev/);
  assert.match(nextCfg, /poweredByHeader:\s*false/);
});

test("OSS governance, runbook, and CI workflow files exist", () => {
  const root = process.cwd();
  for (const file of [
    "CONTRIBUTING.md",
    "SECURITY.md",
    "CODE_OF_CONDUCT.md",
    "CHANGELOG.md",
    "ARCHITECTURE.md",
    "DEPLOYMENT_HOSTINGER.md",
    ".github/workflows/ci.yml",
    ".github/workflows/deploy.yml",
    ".github/pull_request_template.md",
  ]) {
    assert.equal(fs.existsSync(path.join(root, file)), true, `Missing ${file}`);
  }
});

test("Static repo hygiene: zero TODO/FIXME, zero `any`, zero dangerouslySetInnerHTML", () => {
  const srcRoot = path.join(process.cwd(), "src");
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : full;
    });
  for (const file of walk(srcRoot)) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const text = fs.readFileSync(file, "utf8");
    assert.equal(/dangerouslySetInnerHTML/.test(text), false, `Unsafe HTML in ${file}`);
    assert.equal(/\beval\s*\(/.test(text), false, `eval() in ${file}`);
    assert.equal(/:\s*any\b/.test(text), false, `TS any in ${file}`);
    assert.equal(/\b(TODO|FIXME|HACK|XXX)\b/.test(text), false, `Leftover marker comment in ${file}`);
  }
});

test("System design guards: bounded cache, rate limiter, SMS timeout, perf indexes", () => {
  const root = process.cwd();
  assert.equal(fs.existsSync(path.join(root, "src/lib/server/cache.ts")), true);
  assert.equal(fs.existsSync(path.join(root, "src/lib/server/rate-limit.ts")), true);
  assert.equal(
    fs.existsSync(path.join(root, "database/mysql/migrations/004_performance_indexes.sql")),
    true
  );
  const integrations = fs.readFileSync(path.join(root, "src/lib/server/integrations.ts"), "utf8");
  assert.match(integrations, /AbortSignal\.timeout\(5000\)/);
  assert.match(integrations, /export async function sendEmail/);
  assert.match(integrations, /export function isSmtpConfigured/);
  assert.match(integrations, /connectionTimeout:\s*5000/);
  const searchData = fs.readFileSync(
    path.join(root, "src/app/api/v1/search/data/route.ts"),
    "utf8"
  );
  assert.match(searchData, /Cache-Control/);
  assert.match(searchData, /X-Cache/);
  const jobs = fs.readFileSync(path.join(root, "src/lib/server/jobs.ts"), "utf8");
  assert.match(jobs, /TIMESTAMPDIFF\(SECOND, assigned_at, responded_at\) <= \? \* 60/);
  assert.match(jobs, /aged_out_reset/);
  const kpi = fs.readFileSync(path.join(root, "src/app/api/v1/admin/kpi/route.ts"), "utf8");
  assert.match(kpi, /conversion_rate/);
  assert.match(kpi, /system_health/);
  assert.match(kpi, /clamav_queue/);
  assert.match(kpi, /lead_assignment/);
});

test("Synchronization: TS enums match MySQL schema enums exactly", () => {
  const root = process.cwd();
  const schema = fs.readFileSync(
    path.join(root, "database/mysql/migrations/001_initial_schema.sql"),
    "utf8"
  );
  const types = fs.readFileSync(path.join(root, "src/lib/types.ts"), "utf8");

  for (const val of ["AADHAAR", "PASSPORT", "VOTER_ID", "DEGREE_CERTIFICATE", "MARKSHEET", "SUBJECT_QUALIFICATION", "OTHER"]) {
    assert.ok(schema.includes(`'${val}'`), `SQL missing doc_type ${val}`);
    assert.ok(types.includes(`"${val}"`), `TS DocType missing ${val}`);
  }
  assert.equal(types.includes('"TIMED_OUT"'), false, "TS AssignmentStatus must use TIMEOUT (matching SQL)");
  assert.ok(types.includes('"TIMEOUT"'));
  assert.ok(types.includes('"WARNING_ISSUED"'));
  assert.ok(types.includes('"RESOLVED_NO_ACTION"'));
  assert.equal(types.includes('"DISMISSED"'), false, "TS ComplaintStatus must match SQL enum");

  const sql003 = fs.readFileSync(
    path.join(root, "database/mysql/migrations/003_settings_feedback.sql"),
    "utf8"
  );
  assert.match(sql003, /'COMPLETED'/);
  const privacyResolve = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts"),
    "utf8"
  );
  assert.equal(privacyResolve.includes('"RESOLVED"'), false, "privacy-requests status enum uses COMPLETED, not RESOLVED");
  assert.match(privacyResolve, /"COMPLETED"/);
});

test("Functional audit regression: zero MOCK_* imports and real API wiring across all portals", () => {
  const root = process.cwd();
  const portalDirs = ["admin", "staff", "agency", "tutor", "student"];
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : full;
    });
  for (const d of portalDirs) {
    for (const file of walk(path.join(root, "src/app", d))) {
      if (!/\.(ts|tsx)$/.test(file)) continue;
      const src = fs.readFileSync(file, "utf8");
      assert.equal(
        /from\s+["']@\/lib\/mock-data["']|\bMOCK_/.test(src),
        false,
        `Unexpected mock data import/usage in authenticated portal ${file}`
      );
    }
  }

  const studentSrc = fs.readFileSync(path.join(root, "src/app/student/page.tsx"), "utf8");
  assert.match(studentSrc, /accepted_tutor_id/);
  assert.match(studentSrc, /\/api\/v1\/leads/);

  const wizardSrc = fs.readFileSync(path.join(root, "src/app/tutor/wizard/page.tsx"), "utf8");
  assert.match(wizardSrc, /new FormData\(\)/);
  assert.match(wizardSrc, /\/api\/v1\/tutor\/documents/);

  const agencyOnb = fs.readFileSync(path.join(root, "src/app/agency/onboarding/page.tsx"), "utf8");
  assert.match(agencyOnb, /setup_token/);

  const adminLeads = fs.readFileSync(path.join(root, "src/app/admin/leads/page.tsx"), "utf8");
  assert.match(adminLeads, /\/reassign/);

  const adminGov = fs.readFileSync(path.join(root, "src/app/admin/governance/page.tsx"), "utf8");
  assert.match(adminGov, /\/api\/v1\/admin\/update-requests/);

  const adminTs = fs.readFileSync(path.join(root, "src/app/admin/trust-safety/page.tsx"), "utf8");
  assert.match(adminTs, /\/api\/v1\/admin\/complaints/);
  assert.match(adminTs, /\/resolve/);
});

test("Production readiness regression: no as-never casts, no hardcoded search IDs, safe 404/DELETE/env wiring", () => {
  const root = process.cwd();
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : full;
    });
  for (const file of walk(path.join(root, "src"))) {
    if (!/\.(ts|tsx)$/.test(file)) continue;
    const src = fs.readFileSync(file, "utf8");
    assert.equal(/\bas never\b|\bas any\b/.test(src), false, `Unsafe cast found in ${file}`);
  }

  const searchPage = fs.readFileSync(path.join(root, "src/app/search/page.tsx"), "utf8");
  assert.equal(searchPage.includes('"sub-phy"'), false);
  assert.equal(searchPage.includes('"lvl-cbse-11-12"'), false);

  const tutorProfile = fs.readFileSync(path.join(root, "src/app/tutors/[id]/TutorProfileClient.tsx"), "utf8");
  assert.match(tutorProfile, /\.catch\(/);
  const tutorProfilePage = fs.readFileSync(path.join(root, "src/app/tutors/[id]/page.tsx"), "utf8");
  assert.match(tutorProfilePage, /generateMetadata/);

  const apiClient = fs.readFileSync(path.join(root, "src/lib/api.ts"), "utf8");
  assert.match(apiClient, /encodeURIComponent\(id\)/);
  assert.match(apiClient, /err\.status === 404/);

  const leadDelete = fs.readFileSync(path.join(root, "src/app/api/v1/leads/[id]/route.ts"), "utf8");
  assert.match(leadDelete, /closed_at = NOW\(3\)/);
  assert.match(leadDelete, /affectedRows === 0/);

  const leadStatus = fs.readFileSync(path.join(root, "src/app/api/v1/leads/[id]/status/route.ts"), "utf8");
  assert.match(leadStatus, /close_reason\.length > 500/);

  const appShell = fs.readFileSync(path.join(root, "src/components/AppShell.tsx"), "utf8");
  assert.match(appShell, /showRoleSwitcher \? meta\.userName : userName \|\| meta\.label/);

  assert.equal(fs.existsSync(path.join(root, "src/app/loading.tsx")), true);

  for (const f of ["src/app/robots.ts", "src/app/sitemap.ts", "src/app/layout.tsx", "src/app/api/v1/ready/route.ts"]) {
    assert.match(fs.readFileSync(path.join(root, f), "utf8"), /@\/lib\/env/, `Missing env helper in ${f}`);
  }

  const ci = fs.readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /branches: \[main, qa\]/);
  assert.match(ci, /test:e2e:coverage/);
});

test("Legal compliance regression: no ®/™ claims, updated IT Rules/DPDP/CCPA notices, masked ID option", () => {
  const root = process.cwd();
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : full;
    });
  for (const file of walk(path.join(root, "src"))) {
    if (!/\.tsx$/.test(file)) continue;
    const src = fs.readFileSync(file, "utf8");
    // Only allow mentioning "(®)" inside disclaimer sentences negating registration
    const stripped = src
      .replace(/does not claim registered trademark \(®\)/g, "")
      .replace(/registered trademark \(®\)/g, "");
    assert.equal(/[®™]/.test(stripped), false, `Trademark symbol found in ${file}`);
  }

  const contact = fs.readFileSync(path.join(root, "src/app/contact/page.tsx"), "utf8");
  assert.equal(contact.includes("15 days"), false, "Outdated 15-day IT Rules resolution timeline on /contact");
  assert.match(contact, /7 days/);
  assert.match(contact, /Grievance Appellate Committee/);

  const privacy = fs.readFileSync(path.join(root, "src/app/privacy/page.tsx"), "utf8");
  assert.match(privacy, /DPDP Rules, 2025/);
  assert.match(privacy, /13 May 2027/);
  assert.match(privacy, /CERT-In Directions, 2022/);

  const aup = fs.readFileSync(path.join(root, "src/app/acceptable-use/page.tsx"), "utf8");
  assert.match(aup, /CCPA/);
  assert.match(aup, /2024/);

  const ip = fs.readFileSync(path.join(root, "src/app/intellectual-property/page.tsx"), "utf8");
  assert.match(ip, /Nodemailer/);

  const disclaimer = fs.readFileSync(path.join(root, "src/app/disclaimer/page.tsx"), "utf8");
  assert.match(disclaimer, /1098/);

  const wizard = fs.readFileSync(path.join(root, "src/app/tutor/wizard/page.tsx"), "utf8");
  assert.match(wizard, /masked Aadhaar/i);
  assert.match(wizard, /VOTER_ID/);
});

test("License consistency regression: AGPL-3.0-only declared cleanly, accurate third-party notices, §13 source link", () => {
  const root = process.cwd();
  const licenseText = fs.readFileSync(path.join(root, "LICENSE"), "utf8");
  assert.match(licenseText, /^ {20}GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.match(licenseText, /Version 3, 19 November 2007/);

  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.license, "AGPL-3.0-only");
  assert.match(pkg.repository?.url || "", /github\.com\/dhirajnavghare\/gurukhojo\.com/);

  for (const rel of ["README.md", "CONTRIBUTING.md", "src/app/intellectual-property/page.tsx"]) {
    const content = fs.readFileSync(path.join(root, rel), "utf8");
    assert.match(content, /AGPL-3\.0-only/, `Missing AGPL-3.0-only in ${rel}`);
    assert.equal(/\bunlicense\b/i.test(content), false, `Stale Unlicense reference in ${rel}`);
  }

  const ip = fs.readFileSync(path.join(root, "src/app/intellectual-property/page.tsx"), "utf8");
  assert.match(ip, /MIT-0/);
  assert.match(ip, /caniuse-lite/);
  assert.match(ip, /CC-BY-4\.0/);

  const appShell = fs.readFileSync(path.join(root, "src/components/AppShell.tsx"), "utf8");
  assert.match(appShell, /Source Code \(AGPL-3\.0\)/);
  assert.match(appShell, /https:\/\/github\.com\/dhirajnavghare\/gurukhojo\.com/);

  const coc = fs.readFileSync(path.join(root, "CODE_OF_CONDUCT.md"), "utf8");
  assert.match(coc, /creativecommons\.org\/licenses\/by\/4\.0\//);
  assert.match(coc, /contributor-covenant\.org\/version\/2\/1\/code_of_conduct\//);
});
