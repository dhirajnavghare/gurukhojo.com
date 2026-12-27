import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  DUMMY_PASSWORD_HASH,
  generateResetToken,
  hashPassword,
  hashResetToken,
  validatePasswordPolicy,
  verifyPassword,
} from "../src/lib/server/password.ts";
import {
  buildConfigFromSettings,
  resolveCapabilities,
  toPublicCapabilities,
} from "../src/lib/config-schema.ts";

test("Password policy enforces length, complexity, and rejects weak passwords", () => {
  assert.equal(validatePasswordPolicy("").ok, false);
  assert.equal(validatePasswordPolicy("short1!").ok, false);
  assert.equal(validatePasswordPolicy("onlyletterslongenough").ok, false);
  assert.equal(validatePasswordPolicy("123456789012").ok, false);
  assert.equal(validatePasswordPolicy("password123").ok, false);
  assert.equal(validatePasswordPolicy(" ".repeat(14)).ok, false);
  assert.equal(validatePasswordPolicy("a".repeat(129)).ok, false);
  assert.equal(validatePasswordPolicy("StrongPass!2026").ok, true);
});

test("scrypt hash & verify: unique salts, verifies match, rejects wrong/malformed/dummy", async () => {
  const h1 = await hashPassword("UniqueStrong!2026");
  const h2 = await hashPassword("UniqueStrong!2026");
  assert.notEqual(h1, h2, "Each password hash must use a unique random salt");
  assert.match(h1, /^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(await verifyPassword("UniqueStrong!2026", h1), true);
  assert.equal(await verifyPassword("WrongPassword!2026", h1), false);
  assert.equal(await verifyPassword("UniqueStrong!2026", null), false);
  assert.equal(await verifyPassword("UniqueStrong!2026", DUMMY_PASSWORD_HASH), false);
  assert.equal(await verifyPassword("UniqueStrong!2026", "invalid-format"), false);
});

test("Password reset token uses CSPRNG and SHA-256 hash never matches raw token", () => {
  const a = generateResetToken();
  const b = generateResetToken();
  assert.notEqual(a.rawToken, b.rawToken);
  assert.notEqual(a.tokenHash, b.tokenHash);
  assert.notEqual(a.rawToken, a.tokenHash);
  assert.equal(a.tokenHash, hashResetToken(a.rawToken));
  assert.equal(a.tokenHash.length, 64);
});

test("auth_password_enabled defaults false and exposes cleanly in public capabilities", () => {
  const env = {
    emailSmtp: true,
    smsMsg91: false,
    whatsapp: false,
    s3: false,
    clamav: false,
    captcha: false,
    payments: false,
    analytics: false,
    maps: false,
  };
  const off = toPublicCapabilities(resolveCapabilities(buildConfigFromSettings({}), env));
  assert.equal(off.password_auth_enabled, false);
  const on = toPublicCapabilities(
    resolveCapabilities(buildConfigFromSettings({ auth_password_enabled: true }), env)
  );
  assert.equal(on.password_auth_enabled, true);
});

test("Static OWASP regressions: role check, Sec-Fetch-Site CSRF, honest notifications, pincode lookup, pre-buffer upload cap", () => {
  const root = process.cwd();
  const authSrc = fs.readFileSync(path.join(root, "src/lib/server/auth.ts"), "utf8");
  assert.match(authSrc, /sec-fetch-site/);
  assert.match(authSrc, /rows\[0\]\.role !== claims\.role/);

  const integSrc = fs.readFileSync(path.join(root, "src/lib/server/integrations.ts"), "utf8");
  assert.equal(integSrc.includes("${params.message}"), false, "Must never log SMS bodies/tokens");
  assert.match(integSrc, /return \{ delivered: false, provider: "log" \}/);

  const tutorProfileSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/tutor/profile/route.ts"),
    "utf8"
  );
  assert.equal(tutorProfileSrc.includes("VALUES (?, ?, ?, '')"), false, "Must never insert empty pincode");
  assert.match(tutorProfileSrc, /SELECT city_id, pincode FROM areas/);
  assert.match(tutorProfileSrc, /SINGLE_CITY_VIOLATION/);

  const pwdLoginSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/auth/password/login/route.ts"),
    "utf8"
  );
  assert.equal(
    /INSERT\s+INTO\s+sessions\s*\([^)]*\brole\b/i.test(pwdLoginSrc),
    false,
    "sessions table has no role column — password login must not insert sessions.role"
  );

  const nearestAreaSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/search/nearest-area/route.ts"),
    "utf8"
  );
  assert.equal(
    /pincode\s*:/.test(nearestAreaSrc),
    false,
    "Public nearest-area endpoint must not expose pincodes (§7.2)"
  );

  const tutorDocsSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/tutor/documents/route.ts"),
    "utf8"
  );
  assert.ok(
    tutorDocsSrc.indexOf("fileSizeBytes > preMaxBytes") < tutorDocsSrc.indexOf("file.arrayBuffer()"),
    "Must enforce file size limit before reading buffer into RAM"
  );
  assert.match(tutorDocsSrc, /DOC_VIRUS_REJECTED/);
  assert.match(tutorDocsSrc, /scan\.scanner === "clamav" && scan\.clean \? 1 : 0/);
  assert.match(tutorDocsSrc, /multipart\/form-data with a real file/);

  const docDownloadSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/tutor/documents/[id]/download/route.ts"),
    "utf8"
  );
  assert.match(docDownloadSrc, /isAgencyScopedStaff/);
  assert.match(docDownloadSrc, /DOC_ACCESSED/);
  assert.match(docDownloadSrc, /safeEqual\(signedSig, expectedSig\)/);

  const redactionQueueSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/staff/redaction-queue/route.ts"),
    "utf8"
  );
  assert.match(redactionQueueSrc, /isAgencyScopedStaff/);

  const staffDocsSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/staff/documents/[id]/route.ts"),
    "utf8"
  );
  assert.match(staffDocsSrc, /isAgencyScopedStaff/);

  const verQueueSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/verification-queue/route.ts"),
    "utf8"
  );
  assert.match(verQueueSrc, /requireStaffPermission\(req, "DOC_VERIFICATION"\)/);
  assert.match(verQueueSrc, /isAgencyScopedStaff/);

  assert.match(tutorProfileSrc, /validPhotoKey/);
  const studentsListSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/students/route.ts"),
    "utf8"
  );
  assert.match(studentsListSrc, /maskEmail\(/);
  assert.match(studentsListSrc, /maskMobile\(/);

  // §16.2 / §16.3 regression guards
  assert.match(pwdLoginSrc, /is_inactive = 0, last_login_at = NOW\(3\)/);

  const jobsSrc = fs.readFileSync(path.join(root, "src/lib/server/jobs.ts"), "utf8");
  assert.equal(jobsSrc.includes("OR response_rate >= 60"), false, "Penalty must not clear early while response_rate >= 60");
  assert.match(jobsSrc, /auth\?next=\/tutor/);
  assert.match(jobsSrc, /LEAD_ESCALATED/);
  assert.match(jobsSrc, /LEAD_CLOSED_EXPIRED/);
  assert.match(jobsSrc, /SET status = 'TIMEOUT' WHERE id = \? AND status = 'ASSIGNED'/);

  const leadEngineSrc = fs.readFileSync(path.join(root, "src/lib/server/lead-engine.ts"), "utf8");
  assert.match(leadEngineSrc, /tutor_cooldown_hourly_max/);
  assert.match(leadEngineSrc, /tutor_cooldown_daily_max/);

  const dbSrc = fs.readFileSync(path.join(root, "src/lib/db.ts"), "utf8");
  assert.match(dbSrc, /enableKeepAlive:\s*true/);

  // Ensure STAFF sidebar never links to MAIN_ADMIN-only /admin/trust-safety
  const appShellSrc = fs.readFileSync(path.join(root, "src/components/AppShell.tsx"), "utf8");
  const staffNavBlock = appShellSrc.match(/STAFF:\s*\[([\s\S]*?)\],/);
  assert.ok(staffNavBlock, "ROLE_NAV.STAFF must exist");
  assert.equal(
    staffNavBlock[1].includes("/admin/trust-safety"),
    false,
    "ROLE_NAV.STAFF must not link to MAIN_ADMIN-only /admin/trust-safety"
  );
  assert.match(staffNavBlock[1], /\/admin\/feedback/);

  const suspendSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/tutors/[id]/suspend/route.ts"),
    "utf8"
  );
  assert.match(suspendSrc, /RESET_PENALTY/);
  assert.match(suspendSrc, /TUTOR_PENALTY_RESET/);

  const agencyDelSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/agencies/[id]/route.ts"),
    "utf8"
  );
  assert.match(agencyDelSrc, /total_leads_processed/);
  assert.match(agencyDelSrc, /tutors_onboarded/);

  const complaintsSrc = fs.readFileSync(path.join(root, "src/app/api/v1/complaints/route.ts"), "utf8");
  assert.match(complaintsSrc, /COMPLAINT_FILED/);
  const leadsSrc = fs.readFileSync(path.join(root, "src/app/api/v1/leads/route.ts"), "utf8");
  assert.match(leadsSrc, /LEAD_CREATED/);
  assert.match(leadEngineSrc, /LEAD_ASSIGNED/);
  assert.match(leadEngineSrc, /LEAD_REJECTED/);
  assert.match(tutorProfileSrc, /TUTOR_PROFILE_UPDATED/);
  const submitVerSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/tutor/submit-for-verification/route.ts"),
    "utf8"
  );
  assert.match(submitVerSrc, /TUTOR_PROFILE_SUBMITTED/);
  const updateReqSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/tutor/update-request/route.ts"),
    "utf8"
  );
  assert.match(updateReqSrc, /UPDATE_REQUEST_SUBMITTED/);

  // §16.7 / §16.8 rate limiting & OTP invalidation regression guards
  assert.match(tutorProfileSrc, /tutor_profile_upd:\$\{auth\.user\.sub\}`?, 10, 60 \* 60 \* 1000/);
  assert.match(tutorProfileSrc, /PROFILE_UPDATE_RATE_LIMIT/);
  assert.match(leadsSrc, /LEAD_HOURLY_RATE_LIMIT/);
  const otpReqSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/auth/otp/request/route.ts"),
    "utf8"
  );
  assert.match(otpReqSrc, /isMobileAbuseBlocked\(destination\)/);
  assert.match(otpReqSrc, /OTP_HOURLY_RATE_LIMIT/);
  const otpVerSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/auth/otp/verify/route.ts"),
    "utf8"
  );
  assert.match(otpVerSrc, /expires_at = IF\(\? = 1, NOW\(3\), expires_at\)/);
  assert.match(otpVerSrc, /checkOtpFailureStreak\(destination\)/);
  const fraudSrc = fs.readFileSync(path.join(root, "src/lib/server/fraud.ts"), "utf8");
  assert.match(fraudSrc, /\(destination = \? OR \(destination IS NULL AND mobile = \?\)\)/);

  // §17.4: SQL NOT EXISTS check for tutor_busy_slots (never app-layer loop)
  assert.match(leadEngineSrc, /AND NOT EXISTS \(\s*SELECT 1 FROM tutor_busy_slots tbs/);
  assert.equal(leadEngineSrc.includes("WHERE tutor_id IN (?)"), true); // only used for lead_assignments exploration counts
  assert.equal(leadEngineSrc.includes("FROM tutor_busy_slots WHERE tutor_id IN"), false);

  // §17.5: POST /api/v1/leads validates JWT BEFORE body parsing / consent / feature flag checks
  const postStart = leadsSrc.indexOf("export async function POST");
  assert.ok(postStart >= 0);
  const authIdx = leadsSrc.indexOf("getAuthUser(req)", postStart);
  const jsonIdx = leadsSrc.indexOf("readBoundedJson", postStart);
  const featureIdx = leadsSrc.indexOf('requireFeatureEnabled("lead_generation")', postStart);
  assert.ok(authIdx > postStart && authIdx < jsonIdx && authIdx < featureIdx, "JWT must be validated first in POST /api/v1/leads");

  // §19.3: undeclared declared_age on LEAD_SUBMIT must fail closed as minor (require parental consent)
  assert.match(otpVerSrc, /typeof body\.declared_age !== "number"/);

  // Full audit regression guards: cron job allowlist + tutor detail rate limit
  const cronSrc = fs.readFileSync(path.join(root, "src/app/api/v1/cron/run/route.ts"), "utf8");
  assert.match(cronSrc, /VALID_JOBS\.has/);
  const tutorDetailSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/search/tutors/[id]/route.ts"),
    "utf8"
  );
  assert.match(tutorDetailSrc, /checkRateLimit\(/);
  assert.match(tutorDetailSrc, /Cache-Control/);

  const privacyResolveSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts"),
    "utf8"
  );
  assert.match(privacyResolveSrc, /u\.mobile \|\| u\.email \|\| u\.id/);
  assert.match(privacyResolveSrc, /contact_email = IF/);
  assert.match(privacyResolveSrc, /mobile = NULL/);
  assert.match(privacyResolveSrc, /password_hash = NULL/);
  assert.match(privacyResolveSrc, /DELETE FROM staff_permissions/);

  const adminStaffSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/staff/route.ts"),
    "utf8"
  );
  assert.match(adminStaffSrc, /NOT LIKE 'AGENCY:%'/);

  const agencySetupSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/agency/setup/complete/route.ts"),
    "utf8"
  );
  assert.match(agencySetupSrc, /safeEqual\(/);
});

test("Timezone regression: MySQL pools parse UTC and expiry checks run strictly inside SQL", () => {
  const root = process.cwd();
  const dbSrc = fs.readFileSync(path.join(root, "src/lib/db.ts"), "utf8");
  assert.match(dbSrc, /timezone:\s*"Z"/);
  assert.equal(dbSrc.includes('"+05:30"'), false);

  for (const rel of [
    "src/app/api/v1/auth/otp/verify/route.ts",
    "src/app/api/v1/auth/password/reset/route.ts",
    "src/app/api/v1/agency/setup/complete/route.ts",
  ]) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.match(src, /<= NOW\(3\)/, `${rel} must evaluate expiry inside MySQL`);
    assert.equal(
      /new Date\([^)]*expires_at\)\.getTime\(\) < Date\.now\(\)/.test(src),
      false,
      `${rel} must not compare DB DATETIME against JS Date.now()`
    );
  }
});

test("Deep-audit regressions: completeness, atomic state guards, post-commit deletion, scoping, and SQL ranking", () => {
  const root = process.cwd();
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

  // 1. Tutor completeness includes MANUAL_REDACTION_REQUIRED & recomputes across all 4 writers
  const governanceSrc = read("src/lib/server/governance.ts");
  assert.match(governanceSrc, /export async function recomputeTutorCompleteness/);
  assert.match(governanceSrc, /MANUAL_REDACTION_REQUIRED/);
  for (const rel of [
    "src/app/api/v1/tutor/profile/route.ts",
    "src/app/api/v1/tutor/documents/route.ts",
    "src/app/api/v1/staff/documents/[id]/route.ts",
    "src/app/api/v1/admin/update-requests/[id]/approve/route.ts",
  ]) {
    assert.match(read(rel), /recomputeTutorCompleteness\(/, `${rel} must call recomputeTutorCompleteness`);
  }

  // 2. acceptLeadAtomic prevents resurrecting cancelled/expired leads
  const leadEngineSrc = read("src/lib/server/lead-engine.ts");
  assert.match(leadEngineSrc, /lead_status !== "ASSIGNED"/);
  assert.match(
    leadEngineSrc,
    /UPDATE leads[\s\S]*?WHERE id = \? AND status = 'ASSIGNED'/
  );
  assert.match(leadEngineSrc, /lead_expiry_hours/);

  // 3. jobs.ts guards stale timeout penalty on ASSIGNED leads & skips null-mobile SMS retries
  const jobsSrc = read("src/lib/server/jobs.ts");
  assert.match(jobsSrc, /AND l\.status = 'ASSIGNED'/);
  assert.match(jobsSrc, /u\.mobile IS NOT NULL AND u\.mobile <> ''/);

  // 4. Agency-scoped staff isolation on admin KPI, students, leads, and tutors
  assert.match(read("src/app/api/v1/admin/kpi/route.ts"), /isAgencyScopedStaff/);
  assert.match(read("src/app/api/v1/admin/students/route.ts"), /isAgencyScopedStaff/);
  assert.match(read("src/app/api/v1/admin/leads/route.ts"), /getAgencyScopeId/);
  assert.match(read("src/app/api/v1/admin/tutors/route.ts"), /getAgencyScopeId/);

  // 5. Staff document approval claims lock before movePrivateObject
  const staffDocSrc = read("src/app/api/v1/staff/documents/[id]/route.ts");
  const lockClaimIdx = staffDocSrc.indexOf("SET redaction_locked_by = ?");
  const moveIdx = staffDocSrc.indexOf("movePrivateObject(");
  assert.ok(lockClaimIdx > 0 && moveIdx > lockClaimIdx, "Lock must be claimed before movePrivateObject");

  // 6. Irreversible private file deletions happen AFTER conn.commit()
  for (const rel of [
    "src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts",
    "src/app/api/v1/admin/users/[id]/route.ts",
  ]) {
    const src = read(rel);
    const commitIdx = src.indexOf("await conn.commit()");
    const delIdx = src.indexOf("await deletePrivateObject(");
    assert.ok(commitIdx > 0 && delIdx > commitIdx, `${rel} must delete files only after commit`);
  }

  // 7. tutor/leads enforces tutor_contact_visibility feature flag
  assert.match(read("src/app/api/v1/tutor/leads/route.ts"), /tutor_contact_visibility/);

  // 8. password/set enforces rate limiting
  assert.match(read("src/app/api/v1/auth/password/set/route.ts"), /checkRateLimit\(/);

  // 9. POST /api/v1/leads matches mobile OR email for EITHER auth mode
  const leadsSrc = read("src/app/api/v1/leads/route.ts");
  assert.match(leadsSrc, /!matchesMobile && !matchesEmail/);

  // 10. search/tutors computes composite score + penalty multiplier inside SQL ORDER BY and true COUNT(DISTINCT)
  const searchSrc = read("src/app/api/v1/search/tutors/route.ts");
  assert.match(searchSrc, /response_penalty_active/);
  assert.match(searchSrc, /COUNT\(DISTINCT tp\.id\)/);

  // 11. REINSTATE guards against activating PENDING/REJECTED tutors with is_verified = 0
  assert.match(
    read("src/app/api/v1/admin/tutors/[id]/verify/route.ts"),
    /!== "SUSPENDED"/
  );
  assert.match(
    read("src/app/api/v1/admin/tutors/[id]/suspend/route.ts"),
    /!== "SUSPENDED"/
  );

  // 12. Second independent audit regressions
  assert.match(read("src/app/api/v1/tutor/complaints/route.ts"), /created_at AS issued_at/);
  assert.match(read("src/app/api/v1/auth/otp/verify/route.ts"), /secondary_otp_code/);
  // C-1: Signed document URL revocation MUST check sessions.id = signedJti (not hmacKeyedHash session-jti)
  const docDownloadSrc = read("src/app/api/v1/tutor/documents/[id]/download/route.ts");
  assert.match(docDownloadSrc, /WHERE id = \? AND user_id = \? AND revoked_at IS NULL AND expires_at > NOW\(3\)/);
  assert.equal(docDownloadSrc.includes("session-jti:"), false);
  // C-2: Pool enforces SET time_zone = '+00:00' on raw callback PoolConnection
  assert.match(read("src/lib/db.ts"), /corePool\.on\("connection"/);
  assert.match(read("src/lib/db.ts"), /SET time_zone = '\+00:00'/);
  // JWT_SECRET < 32 chars rejected in prod; isMockFallbackAllowed & api.ts blocked in prod
  assert.match(read("src/lib/server/auth.ts"), /secret\.length < 32/);
  assert.match(read("src/lib/server/auth.ts"), /isMockFallbackAllowed[\s\S]*NODE_ENV !== "production"/);
  assert.match(read("src/lib/api.ts"), /ALLOW_FALLBACK[\s\S]*NODE_ENV !== "production"/);
  // H-1: agency link regen rejects non-PENDING and never persists setupUrl in notifications
  const agRegenSrc = read("src/app/api/v1/admin/agencies/[id]/route.ts");
  assert.match(agRegenSrc, /account_status !== "PENDING"/);
  assert.equal(agRegenSrc.match(/notifyUserWithRetry\(pool,\s*\{[\s\S]*?\}\);/)?.[0]?.includes("setupUrl") ?? false, false);
  // H-6 / H-7 / H-11 / uq_agency_name / prod --seed guard / safeNext
  assert.match(read("src/app/api/v1/leads/route.ts"), /INSERT INTO consent_logs/);
  assert.match(read("src/lib/server/lead-engine.ts"), /AND status = 'UNASSIGNED'/);
  assert.match(read("src/app/api/v1/search/tutors/route.ts"), /private, no-store/);
  assert.equal(read("src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts").includes("LEFT(id, 8)"), false);
  assert.equal(read("src/app/api/v1/admin/users/[id]/route.ts").includes("LEFT(id, 8)"), false);
  assert.match(read("scripts/migrate.mjs"), /Refusing to run --seed/);
  assert.match(read("src/app/auth/page.tsx"), /new URL\(raw, window\.location\.origin\)/);
  assert.match(read("src/app/api/v1/admin/complaints/route.ts"), /filed_by.*null/);
  assert.match(read("src/lib/server/integrations.ts"), /stream:\\s\*OK/);
  assert.match(read("src/lib/server/config-service.ts"), /lastKnownGoodBundle/);
  assert.match(read("src/components/RedactionCanvas.tsx"), /toBlob\(/);
  assert.equal(read("scripts/backup.sh").includes("MYSQL_PWD="), false);
});
