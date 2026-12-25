import test from "node:test";
import assert from "node:assert/strict";
import {
  buildConfigFromSettings,
  resolveCapabilities,
  toPublicCapabilities,
  validateSettingChange,
  type EnvAvailability,
} from "../src/lib/config-schema.ts";
import { cacheInvalidatePrefix, cacheSet, cacheGet } from "../src/lib/server/cache.ts";
import { withProviderRetry } from "../src/lib/server/provider-retry.ts";

const NO_ENV: EnvAvailability = {
  emailSmtp: false,
  smsMsg91: false,
  whatsapp: false,
  s3: false,
  clamav: false,
  captcha: false,
  payments: false,
  analytics: false,
  maps: false,
};

test("Matrix 1: Email-only configured resolves EMAIL_ONLY without requiring SMS", () => {
  const cfg = buildConfigFromSettings({ auth_mode: "AUTO" });
  const caps = resolveCapabilities(cfg, { ...NO_ENV, emailSmtp: true });
  assert.equal(caps.effectiveAuthMode, "EMAIL_ONLY");
  assert.deepEqual(caps.authChannels, ["EMAIL"]);
  assert.equal(caps.emailAuthActive, true);
  assert.equal(caps.smsAuthActive, false);
  assert.equal(caps.features.student_registration.effective, true);
  assert.equal(caps.features.lead_generation.effective, true);
  assert.equal(caps.features.notifications.effective, true);
});

test("Matrix 2: SMS-only configured resolves SMS_ONLY without requiring Email", () => {
  const cfg = buildConfigFromSettings({ auth_mode: "AUTO" });
  const caps = resolveCapabilities(cfg, { ...NO_ENV, smsMsg91: true });
  assert.equal(caps.effectiveAuthMode, "SMS_ONLY");
  assert.deepEqual(caps.authChannels, ["SMS"]);
  assert.equal(caps.smsAuthActive, true);
  assert.equal(caps.emailAuthActive, false);
  assert.equal(caps.features.tutor_registration.effective, true);
});

test("Matrix 3: Email + SMS configured supports EITHER and BOTH", () => {
  const bothEnv = { ...NO_ENV, emailSmtp: true, smsMsg91: true };
  const autoCaps = resolveCapabilities(buildConfigFromSettings({ auth_mode: "AUTO" }), bothEnv);
  assert.equal(autoCaps.effectiveAuthMode, "EITHER");
  assert.deepEqual(autoCaps.authChannels, ["EMAIL", "SMS"]);

  const strictBoth = resolveCapabilities(buildConfigFromSettings({ auth_mode: "BOTH" }), bothEnv);
  assert.equal(strictBoth.effectiveAuthMode, "BOTH");
  assert.equal(strictBoth.emailAuthActive, true);
  assert.equal(strictBoth.smsAuthActive, true);
});

test("Matrix 4: Neither provider configured fails closed (DISABLED)", () => {
  const caps = resolveCapabilities(buildConfigFromSettings({ auth_mode: "AUTO" }), NO_ENV);
  assert.equal(caps.effectiveAuthMode, "DISABLED");
  assert.deepEqual(caps.authChannels, []);
  assert.ok(caps.authUnavailableReason);
  assert.equal(caps.features.student_registration.effective, false);
  assert.equal(caps.features.tutor_registration.effective, false);
  assert.equal(caps.features.agency_registration.effective, false);
  assert.equal(caps.features.lead_generation.effective, false);
  assert.equal(caps.features.notifications.effective, false);
  // Guest browsing remains independently usable
  assert.equal(caps.features.guest_browsing.effective, true);
});

test("Matrix 5 & 6: Forced Email-only or SMS-only fails closed when provider unavailable", () => {
  const emailMissing = resolveCapabilities(
    buildConfigFromSettings({ auth_mode: "EMAIL_ONLY" }),
    { ...NO_ENV, smsMsg91: true }
  );
  assert.equal(emailMissing.effectiveAuthMode, "DISABLED");
  assert.equal(emailMissing.warnings.length >= 1, true);

  const smsMissing = resolveCapabilities(
    buildConfigFromSettings({ auth_mode: "SMS_ONLY" }),
    { ...NO_ENV, emailSmtp: true }
  );
  assert.equal(smsMissing.effectiveAuthMode, "DISABLED");
  assert.equal(smsMissing.warnings.length >= 1, true);

  const bothMissingOne = resolveCapabilities(
    buildConfigFromSettings({ auth_mode: "BOTH" }),
    { ...NO_ENV, emailSmtp: true }
  );
  assert.equal(bothMissingOne.effectiveAuthMode, "DISABLED");
});

test("Matrix 7 & 8: Optional integrations & feature dependencies propagate cleanly", () => {
  const cfg = buildConfigFromSettings({
    feature_payments: true, // enabled without gateway env -> blocked!
    feature_student_registration: false, // disables dependent lead_generation!
    provider_whatsapp_enabled: false,
    provider_captcha_enabled: true, // missing env -> warning!
  });
  const caps = resolveCapabilities(cfg, { ...NO_ENV, emailSmtp: true });
  assert.equal(caps.features.payments.effective, false);
  assert.equal(caps.features.lead_generation.effective, false);
  assert.match(caps.features.lead_generation.reason || "", /student_registration/);
  assert.equal(caps.warnings.some((w) => w.includes("CAPTCHA")), true);
});

test("Matrix 9: Active configuration cache invalidates cleanly on update", () => {
  cacheSet("config:runtime:v1", { version: 1 }, 60_000);
  assert.deepEqual(cacheGet("config:runtime:v1"), { version: 1 });
  cacheInvalidatePrefix("config:");
  assert.equal(cacheGet("config:runtime:v1"), null);
});

test("Matrix 10 & 11: Validation rejects invalid settings and missing provider prerequisites", () => {
  const env = { ...NO_ENV, emailSmtp: true };
  assert.equal(validateSettingChange("auth_otp_length", 2, env, {}).ok, false);
  assert.equal(validateSettingChange("auth_otp_length", 6, env, {}).ok, true);
  assert.equal(validateSettingChange("auth_otp_ttl_seconds", 10, env, {}).ok, false);
  assert.equal(validateSettingChange("lead_response_window_minutes", -5, env, {}).ok, false);
  assert.equal(validateSettingChange("auth_mode", "SMS_ONLY", env, {}).ok, false);
  assert.equal(validateSettingChange("auth_mode", "BOTH", env, {}).ok, false);
  assert.equal(validateSettingChange("auth_mode", "EMAIL_ONLY", env, {}).ok, true);
  assert.equal(validateSettingChange("feature_payments", true, env, {}).ok, false);
  assert.equal(validateSettingChange("provider_storage_mode", "S3", env, {}).ok, false);
  assert.equal(validateSettingChange("nonexistent_key", 1, env, {}).ok, false);

  const pub = toPublicCapabilities(resolveCapabilities(buildConfigFromSettings({}), env));
  const serialized = JSON.stringify(pub);
  assert.equal(serialized.includes("SMTP_PASSWORD"), false);
  assert.equal(serialized.includes("MSG91_AUTH_KEY"), false);
  assert.equal(pub.email_auth_enabled, true);
  assert.equal(pub.sms_auth_enabled, false);
});

test("Matrix 12: Provider retry recovers after transient failure and caps retries", async () => {
  let attempts = 0;
  const recovered = await withProviderRetry(async () => {
    attempts += 1;
    return attempts === 2
      ? { delivered: true, provider: "smtp" }
      : { delivered: false, provider: "smtp", error: "timeout" };
  }, 2, 10);
  assert.equal(recovered.delivered, true);
  assert.equal(attempts, 2);

  let failAttempts = 0;
  const failed = await withProviderRetry(async () => {
    failAttempts += 1;
    return { delivered: false, provider: "msg91", error: "timeout" };
  }, 1, 10);
  assert.equal(failed.delivered, false);
  assert.equal(failAttempts, 2);
});
