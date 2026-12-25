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
  assert.match(h1, /^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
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

  const tutorDocsSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/tutor/documents/route.ts"),
    "utf8"
  );
  assert.ok(
    tutorDocsSrc.indexOf("fileSizeBytes > preMaxBytes") < tutorDocsSrc.indexOf("file.arrayBuffer()"),
    "Must enforce file size limit before reading buffer into RAM"
  );

  const privacyResolveSrc = fs.readFileSync(
    path.join(root, "src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts"),
    "utf8"
  );
  assert.match(privacyResolveSrc, /u\.mobile \|\| u\.email \|\| u\.id/);
  assert.match(privacyResolveSrc, /contact_email = IF/);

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
