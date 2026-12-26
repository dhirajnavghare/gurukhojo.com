// Pure zero-dependency adaptive configuration schema, defaults, dependency resolver,
// and validator. Directly importable from Node `--test`, Next.js server, and React UI.

export type AuthModeSetting =
  | "AUTO"
  | "EMAIL_ONLY"
  | "SMS_ONLY"
  | "EITHER"
  | "BOTH"
  | "DISABLED";

export type EffectiveAuthMode =
  | "EMAIL_ONLY"
  | "SMS_ONLY"
  | "EITHER"
  | "BOTH"
  | "DISABLED";

export type AuthChannel = "EMAIL" | "SMS";

export type FeatureKey =
  | "student_registration"
  | "tutor_registration"
  | "agency_registration"
  | "guest_browsing"
  | "tutor_document_verification"
  | "lead_generation"
  | "tutor_contact_visibility"
  | "notifications"
  | "geographic_search"
  | "payments"
  | "reviews_ratings";

export type ProviderKey =
  | "email"
  | "sms"
  | "whatsapp"
  | "storage"
  | "clamav"
  | "captcha"
  | "payments"
  | "analytics"
  | "maps";

export interface EnvAvailability {
  emailSmtp: boolean;
  smsMsg91: boolean;
  whatsapp: boolean;
  s3: boolean;
  clamav: boolean;
  captcha: boolean;
  payments: boolean;
  analytics: boolean;
  maps: boolean;
}

export interface AdaptiveConfig {
  auth: {
    mode: AuthModeSetting;
    otpLength: number;
    otpTtlSeconds: number;
    otpMaxAttempts: number;
    otpResendCooldownSecs: number;
    sessionExpiryHours: number;
    requireGuardianForMinors: boolean;
    passwordEnabled: boolean;
  };
  features: Record<FeatureKey, boolean>;
  providers: {
    emailEnabled: boolean;
    smsEnabled: boolean;
    whatsappEnabled: boolean;
    storageMode: "LOCAL_PRIVATE" | "S3";
    captchaEnabled: boolean;
    analyticsEnabled: boolean;
    paymentsEnabled: boolean;
  };
  business: {
    lead_response_window_minutes: number;
    lead_escalation_hours: number;
    lead_stale_accepted_hours: number;
    lead_expiry_hours: number;
    match_radius_km: number;
    tutor_cooldown_hourly_max: number;
    tutor_cooldown_daily_max: number;
    tutor_inactivity_days: number;
    tutor_busy_max_hours: number;
    complaint_suspension_threshold: number;
    ocr_min_confidence: number;
    otp_hourly_limit: number;
    lead_submit_hourly_limit: number;
    student_pii_retention_months: number;
    audit_log_retention_months: number;
  };
  regional: {
    timezone: string;
    currency: string;
    defaultLocale: string;
  };
}

export interface ResolvedFeatureState {
  configured: boolean;
  effective: boolean;
  reason?: string;
}

export interface ProviderStatus {
  key: ProviderKey;
  label: string;
  configuredInEnv: boolean;
  enabledByAdmin: boolean;
  active: boolean;
  optional: boolean;
  note: string;
}

export interface ResolvedCapabilities {
  effectiveAuthMode: EffectiveAuthMode;
  authChannels: AuthChannel[];
  emailAuthActive: boolean;
  smsAuthActive: boolean;
  authUnavailableReason: string | null;
  otpLength: number;
  otpTtlSeconds: number;
  otpMaxAttempts: number;
  otpResendCooldownSecs: number;
  sessionExpiryHours: number;
  requireGuardianForMinors: boolean;
  passwordAuthActive: boolean;
  features: Record<FeatureKey, ResolvedFeatureState>;
  providers: ProviderStatus[];
  regional: AdaptiveConfig["regional"];
  warnings: string[];
}

export const DEFAULT_ADAPTIVE_CONFIG: AdaptiveConfig = {
  auth: {
    mode: "AUTO",
    otpLength: 6,
    otpTtlSeconds: 300,
    otpMaxAttempts: 3,
    otpResendCooldownSecs: 45,
    sessionExpiryHours: 24,
    requireGuardianForMinors: true,
    passwordEnabled: false,
  },
  features: {
    student_registration: true,
    tutor_registration: true,
    agency_registration: true,
    guest_browsing: true,
    tutor_document_verification: true,
    lead_generation: true,
    tutor_contact_visibility: true,
    notifications: true,
    geographic_search: true,
    payments: false,
    reviews_ratings: false,
  },
  providers: {
    emailEnabled: true,
    smsEnabled: true,
    whatsappEnabled: false,
    storageMode: "LOCAL_PRIVATE",
    captchaEnabled: false,
    analyticsEnabled: false,
    paymentsEnabled: false,
  },
  business: {
    lead_response_window_minutes: 30,
    lead_escalation_hours: 4,
    lead_stale_accepted_hours: 72,
    lead_expiry_hours: 24,
    match_radius_km: 5,
    tutor_cooldown_hourly_max: 3,
    tutor_cooldown_daily_max: 20,
    tutor_inactivity_days: 90,
    tutor_busy_max_hours: 24,
    complaint_suspension_threshold: 3,
    ocr_min_confidence: 90,
    otp_hourly_limit: 5,
    lead_submit_hourly_limit: 3,
    student_pii_retention_months: 12,
    audit_log_retention_months: 12,
  },
  regional: {
    timezone: "Asia/Kolkata",
    currency: "INR",
    defaultLocale: "en-IN",
  },
};

function asBool(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === "boolean") return raw;
  if (raw === "true" || raw === 1 || raw === "1") return true;
  if (raw === "false" || raw === 0 || raw === "0") return false;
  return fallback;
}

function asNum(raw: unknown, fallback: number): number {
  const n = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function asStr(raw: unknown, fallback: string): string {
  return typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
}

/** Merge flat key/value `platform_settings` rows safely over typed defaults. */
export function buildConfigFromSettings(rows: Record<string, unknown>): AdaptiveConfig {
  const d = DEFAULT_ADAPTIVE_CONFIG;
  const rawMode = asStr(rows.auth_mode, d.auth.mode).toUpperCase();
  const allowedModes: AuthModeSetting[] = [
    "AUTO",
    "EMAIL_ONLY",
    "SMS_ONLY",
    "EITHER",
    "BOTH",
    "DISABLED",
  ];
  const mode: AuthModeSetting = allowedModes.includes(rawMode as AuthModeSetting)
    ? (rawMode as AuthModeSetting)
    : "AUTO";

  const rawStorage = asStr(rows.provider_storage_mode, d.providers.storageMode).toUpperCase();
  const storageMode: "LOCAL_PRIVATE" | "S3" = rawStorage === "S3" ? "S3" : "LOCAL_PRIVATE";

  return {
    auth: {
      mode,
      otpLength: Math.min(8, Math.max(4, Math.round(asNum(rows.auth_otp_length, d.auth.otpLength)))),
      otpTtlSeconds: Math.min(900, Math.max(60, Math.round(asNum(rows.auth_otp_ttl_seconds, d.auth.otpTtlSeconds)))),
      otpMaxAttempts: Math.min(3, Math.max(1, Math.round(asNum(rows.auth_otp_max_attempts, d.auth.otpMaxAttempts)))),
      otpResendCooldownSecs: Math.min(
        300,
        Math.max(15, Math.round(asNum(rows.auth_otp_resend_cooldown_secs, d.auth.otpResendCooldownSecs)))
      ),
      sessionExpiryHours: Math.min(
        168,
        Math.max(1, Math.round(asNum(rows.auth_session_expiry_hours, d.auth.sessionExpiryHours)))
      ),
      requireGuardianForMinors: asBool(
        rows.auth_require_guardian_for_minors,
        d.auth.requireGuardianForMinors
      ),
      passwordEnabled: asBool(rows.auth_password_enabled, d.auth.passwordEnabled),
    },
    features: {
      student_registration: asBool(rows.feature_student_registration, d.features.student_registration),
      tutor_registration: asBool(rows.feature_tutor_registration, d.features.tutor_registration),
      agency_registration: asBool(rows.feature_agency_registration, d.features.agency_registration),
      guest_browsing: asBool(rows.feature_guest_browsing, d.features.guest_browsing),
      tutor_document_verification: asBool(
        rows.feature_tutor_document_verification,
        d.features.tutor_document_verification
      ),
      lead_generation: asBool(rows.feature_lead_generation, d.features.lead_generation),
      tutor_contact_visibility: asBool(
        rows.feature_tutor_contact_visibility,
        d.features.tutor_contact_visibility
      ),
      notifications: asBool(rows.feature_notifications, d.features.notifications),
      geographic_search: asBool(rows.feature_geographic_search, d.features.geographic_search),
      payments: asBool(rows.feature_payments, d.features.payments),
      reviews_ratings: asBool(rows.feature_reviews_ratings, d.features.reviews_ratings),
    },
    providers: {
      emailEnabled: asBool(rows.provider_email_enabled, d.providers.emailEnabled),
      smsEnabled: asBool(rows.provider_sms_enabled, d.providers.smsEnabled),
      whatsappEnabled: asBool(rows.provider_whatsapp_enabled, d.providers.whatsappEnabled),
      storageMode,
      captchaEnabled: asBool(rows.provider_captcha_enabled, d.providers.captchaEnabled),
      analyticsEnabled: asBool(rows.provider_analytics_enabled, d.providers.analyticsEnabled),
      paymentsEnabled: asBool(rows.provider_payments_enabled, d.providers.paymentsEnabled),
    },
    business: {
      lead_response_window_minutes: Math.min(240, Math.max(5, Math.round(asNum(rows.lead_response_window_minutes, d.business.lead_response_window_minutes)))),
      lead_escalation_hours: Math.min(72, Math.max(1, Math.round(asNum(rows.lead_escalation_hours, d.business.lead_escalation_hours)))),
      lead_stale_accepted_hours: Math.min(336, Math.max(6, Math.round(asNum(rows.lead_stale_accepted_hours, d.business.lead_stale_accepted_hours)))),
      lead_expiry_hours: Math.min(168, Math.max(1, Math.round(asNum(rows.lead_expiry_hours, d.business.lead_expiry_hours)))),
      match_radius_km: Math.min(50, Math.max(1, Math.round(asNum(rows.match_radius_km, d.business.match_radius_km)))),
      tutor_cooldown_hourly_max: Math.min(30, Math.max(1, Math.round(asNum(rows.tutor_cooldown_hourly_max, d.business.tutor_cooldown_hourly_max)))),
      tutor_cooldown_daily_max: Math.min(100, Math.max(1, Math.round(asNum(rows.tutor_cooldown_daily_max, d.business.tutor_cooldown_daily_max)))),
      tutor_inactivity_days: Math.min(365, Math.max(7, Math.round(asNum(rows.tutor_inactivity_days, d.business.tutor_inactivity_days)))),
      tutor_busy_max_hours: Math.min(168, Math.max(1, Math.round(asNum(rows.tutor_busy_max_hours, d.business.tutor_busy_max_hours)))),
      complaint_suspension_threshold: Math.min(20, Math.max(1, Math.round(asNum(rows.complaint_suspension_threshold, d.business.complaint_suspension_threshold)))),
      ocr_min_confidence: Math.min(99, Math.max(50, Math.round(asNum(rows.ocr_min_confidence, d.business.ocr_min_confidence)))),
      otp_hourly_limit: Math.min(30, Math.max(1, Math.round(asNum(rows.otp_hourly_limit, d.business.otp_hourly_limit)))),
      lead_submit_hourly_limit: Math.min(20, Math.max(1, Math.round(asNum(rows.lead_submit_hourly_limit, d.business.lead_submit_hourly_limit)))),
      student_pii_retention_months: Math.min(120, Math.max(1, Math.round(asNum(rows.student_pii_retention_months, d.business.student_pii_retention_months)))),
      audit_log_retention_months: Math.min(120, Math.max(6, Math.round(asNum(rows.audit_log_retention_months, d.business.audit_log_retention_months)))),
    },
    regional: {
      timezone: asStr(rows.regional_timezone, d.regional.timezone),
      currency: asStr(rows.regional_currency, d.regional.currency),
      defaultLocale: asStr(rows.regional_default_locale, d.regional.defaultLocale),
    },
  };
}

/**
 * Derive effective runtime capabilities from admin configuration AND live env availability.
 * Never silently downgrades security or bypasses verification when a provider is unavailable.
 */
export function resolveCapabilities(
  config: AdaptiveConfig,
  env: EnvAvailability
): ResolvedCapabilities {
  const warnings: string[] = [];
  const emailActive = env.emailSmtp && config.providers.emailEnabled;
  const smsActive = env.smsMsg91 && config.providers.smsEnabled;

  let effectiveAuthMode: EffectiveAuthMode = "DISABLED";
  let authUnavailableReason: string | null = null;

  switch (config.auth.mode) {
    case "AUTO":
      if (emailActive && smsActive) effectiveAuthMode = "EITHER";
      else if (emailActive) effectiveAuthMode = "EMAIL_ONLY";
      else if (smsActive) effectiveAuthMode = "SMS_ONLY";
      else {
        effectiveAuthMode = "DISABLED";
        authUnavailableReason =
          "Sign-in and verification are temporarily unavailable because no communication provider is active.";
        warnings.push("No Email (SMTP) or SMS (MSG91) provider is active — auth fails closed.");
      }
      break;
    case "EMAIL_ONLY":
      if (emailActive) effectiveAuthMode = "EMAIL_ONLY";
      else {
        effectiveAuthMode = "DISABLED";
        authUnavailableReason = "Email verification is currently unavailable.";
        warnings.push("auth_mode=EMAIL_ONLY requested, but Email (SMTP) is disabled or missing credentials.");
      }
      break;
    case "SMS_ONLY":
      if (smsActive) effectiveAuthMode = "SMS_ONLY";
      else {
        effectiveAuthMode = "DISABLED";
        authUnavailableReason = "Mobile OTP verification is currently unavailable.";
        warnings.push("auth_mode=SMS_ONLY requested, but SMS (MSG91) is disabled or missing credentials.");
      }
      break;
    case "EITHER":
      if (emailActive && smsActive) effectiveAuthMode = "EITHER";
      else if (emailActive) {
        effectiveAuthMode = "EMAIL_ONLY";
        warnings.push("auth_mode=EITHER degraded cleanly to EMAIL_ONLY because SMS is unavailable.");
      } else if (smsActive) {
        effectiveAuthMode = "SMS_ONLY";
        warnings.push("auth_mode=EITHER degraded cleanly to SMS_ONLY because Email is unavailable.");
      } else {
        effectiveAuthMode = "DISABLED";
        authUnavailableReason = "Verification services are temporarily unavailable.";
        warnings.push("auth_mode=EITHER has zero active providers — auth fails closed.");
      }
      break;
    case "BOTH":
      if (emailActive && smsActive) effectiveAuthMode = "BOTH";
      else {
        effectiveAuthMode = "DISABLED";
        authUnavailableReason =
          "Both email and mobile verification are required, and at least one channel is currently unavailable.";
        warnings.push("auth_mode=BOTH requires BOTH Email and SMS active — failing closed.");
      }
      break;
    case "DISABLED":
      effectiveAuthMode = "DISABLED";
      authUnavailableReason = "Account verification and sign-in are temporarily disabled by the administrator.";
      break;
  }

  const emailAuthActive =
    effectiveAuthMode === "EMAIL_ONLY" || effectiveAuthMode === "EITHER" || effectiveAuthMode === "BOTH";
  const smsAuthActive =
    effectiveAuthMode === "SMS_ONLY" || effectiveAuthMode === "EITHER" || effectiveAuthMode === "BOTH";
  const authChannels: AuthChannel[] = [];
  if (emailAuthActive) authChannels.push("EMAIL");
  if (smsAuthActive) authChannels.push("SMS");
  const authAvailable = effectiveAuthMode !== "DISABLED";

  const evaluate = (
    key: FeatureKey,
    deps: Array<{ ok: boolean; reason: string }>
  ): ResolvedFeatureState => {
    const configured = config.features[key];
    if (!configured) return { configured: false, effective: false, reason: "Disabled by administrator." };
    for (const dep of deps) {
      if (!dep.ok) return { configured: true, effective: false, reason: dep.reason };
    }
    return { configured: true, effective: true };
  };

  const notificationsActive =
    config.features.notifications && (emailActive || smsActive || (env.whatsapp && config.providers.whatsappEnabled));
  const paymentsProviderActive = env.payments && config.providers.paymentsEnabled;

  const features: Record<FeatureKey, ResolvedFeatureState> = {
    guest_browsing: evaluate("guest_browsing", []),
    student_registration: evaluate("student_registration", [
      { ok: authAvailable, reason: authUnavailableReason || "Verification provider unavailable." },
    ]),
    tutor_registration: evaluate("tutor_registration", [
      { ok: authAvailable, reason: authUnavailableReason || "Verification provider unavailable." },
    ]),
    agency_registration: evaluate("agency_registration", [
      { ok: authAvailable, reason: authUnavailableReason || "Verification provider unavailable." },
    ]),
    tutor_document_verification: evaluate("tutor_document_verification", []),
    lead_generation: evaluate("lead_generation", [
      { ok: authAvailable, reason: authUnavailableReason || "Verification provider unavailable." },
      { ok: config.features.student_registration, reason: "Depends on student_registration feature." },
    ]),
    tutor_contact_visibility: evaluate("tutor_contact_visibility", []),
    notifications: evaluate("notifications", [
      { ok: notificationsActive, reason: "No notification delivery provider (Email/SMS/WhatsApp) is active." },
    ]),
    geographic_search: evaluate("geographic_search", []),
    payments: evaluate("payments", [
      { ok: paymentsProviderActive, reason: "Payment gateway provider is not configured or enabled." },
    ]),
    reviews_ratings: evaluate("reviews_ratings", []),
  };

  if (config.providers.storageMode === "S3" && !env.s3) {
    warnings.push("provider_storage_mode=S3 selected, but S3 credentials/buckets are missing — using local private storage.");
  }
  if (config.providers.captchaEnabled && !env.captcha) {
    warnings.push("CAPTCHA enabled in settings, but CAPTCHA keys are not configured in environment.");
  }

  const providers: ProviderStatus[] = [
    {
      key: "email",
      label: "Email (SMTP / Hostinger)",
      configuredInEnv: env.emailSmtp,
      enabledByAdmin: config.providers.emailEnabled,
      active: emailActive,
      optional: true,
      note: env.emailSmtp ? "SMTP host/user/password detected" : "Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD",
    },
    {
      key: "sms",
      label: "SMS / OTP (MSG91)",
      configuredInEnv: env.smsMsg91,
      enabledByAdmin: config.providers.smsEnabled,
      active: smsActive,
      optional: true,
      note: env.smsMsg91 ? "MSG91 key detected" : "Requires TRAI DLT + MSG91_AUTH_KEY",
    },
    {
      key: "whatsapp",
      label: "WhatsApp Business",
      configuredInEnv: env.whatsapp,
      enabledByAdmin: config.providers.whatsappEnabled,
      active: env.whatsapp && config.providers.whatsappEnabled,
      optional: true,
      note: env.whatsapp ? "Provider token detected" : "Optional — WHATSAPP_API_TOKEN not set",
    },
    {
      key: "storage",
      label: `Document Storage (${config.providers.storageMode})`,
      configuredInEnv: config.providers.storageMode === "S3" ? env.s3 : true,
      enabledByAdmin: true,
      active: true,
      optional: false,
      note: env.s3 ? "S3 bucket config detected" : "Using private disk outside public/ (.private-uploads/)",
    },
    {
      key: "clamav",
      label: "ClamAV Malware Scanner",
      configuredInEnv: env.clamav,
      enabledByAdmin: env.clamav,
      active: env.clamav,
      optional: true,
      note: env.clamav ? "CLAMAV_HOST configured" : "Optional — skipped when unconfigured",
    },
    {
      key: "captcha",
      label: "CAPTCHA / Bot Protection",
      configuredInEnv: env.captcha,
      enabledByAdmin: config.providers.captchaEnabled,
      active: env.captcha && config.providers.captchaEnabled,
      optional: true,
      note: env.captcha ? "Site/secret key detected" : "Optional — CAPTCHA_SECRET_KEY not set",
    },
    {
      key: "payments",
      label: "Payment Gateway",
      configuredInEnv: env.payments,
      enabledByAdmin: config.providers.paymentsEnabled,
      active: paymentsProviderActive,
      optional: true,
      note: env.payments ? "Gateway credentials detected" : "Disabled in MVP (off-platform settlement)",
    },
    {
      key: "analytics",
      label: "Privacy Analytics",
      configuredInEnv: env.analytics,
      enabledByAdmin: config.providers.analyticsEnabled,
      active: env.analytics && config.providers.analyticsEnabled,
      optional: true,
      note: env.analytics ? "Analytics ID detected" : "Zero tracking scripts enabled",
    },
    {
      key: "maps",
      label: "Maps / Geocoding",
      configuredInEnv: env.maps,
      enabledByAdmin: env.maps,
      active: env.maps,
      optional: true,
      note: env.maps ? "Maps key detected" : "Using built-in Haversine centroid distance",
    },
  ];

  return {
    effectiveAuthMode,
    authChannels,
    emailAuthActive,
    smsAuthActive,
    authUnavailableReason,
    otpLength: config.auth.otpLength,
    otpTtlSeconds: config.auth.otpTtlSeconds,
    otpMaxAttempts: config.auth.otpMaxAttempts,
    otpResendCooldownSecs: config.auth.otpResendCooldownSecs,
    sessionExpiryHours: config.auth.sessionExpiryHours,
    requireGuardianForMinors: config.auth.requireGuardianForMinors,
    passwordAuthActive: config.auth.passwordEnabled,
    features,
    providers,
    regional: config.regional,
    warnings,
  };
}

/** Public-safe subset returned by `/api/v1/capabilities` (never leaks env names/secrets). */
export function toPublicCapabilities(caps: ResolvedCapabilities) {
  return {
    auth_mode: caps.effectiveAuthMode,
    auth_channels: caps.authChannels,
    email_auth_enabled: caps.emailAuthActive,
    sms_auth_enabled: caps.smsAuthActive,
    auth_unavailable_reason: caps.authUnavailableReason,
    otp_length: caps.otpLength,
    otp_ttl_seconds: caps.otpTtlSeconds,
    otp_resend_cooldown_secs: caps.otpResendCooldownSecs,
    require_guardian_for_minors: caps.requireGuardianForMinors,
    password_auth_enabled: caps.passwordAuthActive,
    features: Object.fromEntries(
      Object.entries(caps.features).map(([k, v]) => [k, v.effective])
    ) as Record<FeatureKey, boolean>,
    regional: caps.regional,
  };
}

const NUMERIC_RANGES: Record<string, [number, number]> = {
  auth_otp_length: [4, 8],
  auth_otp_ttl_seconds: [60, 900],
  auth_otp_max_attempts: [1, 3],
  auth_otp_resend_cooldown_secs: [15, 300],
  auth_session_expiry_hours: [1, 168],
  lead_response_window_minutes: [5, 240],
  lead_escalation_hours: [1, 72],
  lead_stale_accepted_hours: [6, 336],
  lead_expiry_hours: [1, 168],
  match_radius_km: [1, 50],
  tutor_cooldown_hourly_max: [1, 30],
  tutor_cooldown_daily_max: [1, 100],
  tutor_inactivity_days: [7, 365],
  tutor_busy_max_hours: [1, 168],
  complaint_suspension_threshold: [1, 20],
  ocr_min_confidence: [50, 99],
  otp_hourly_limit: [1, 30],
  lead_submit_hourly_limit: [1, 20],
  student_pii_retention_months: [1, 120],
  audit_log_retention_months: [6, 120],
};

const ENUM_ALLOWED: Record<string, string[]> = {
  auth_mode: ["AUTO", "EMAIL_ONLY", "SMS_ONLY", "EITHER", "BOTH", "DISABLED"],
  provider_storage_mode: ["LOCAL_PRIVATE", "S3"],
};

const BOOLEAN_KEYS = new Set([
  "auth_require_guardian_for_minors",
  "auth_password_enabled",
  "feature_student_registration",
  "feature_tutor_registration",
  "feature_agency_registration",
  "feature_guest_browsing",
  "feature_tutor_document_verification",
  "feature_lead_generation",
  "feature_tutor_contact_visibility",
  "feature_notifications",
  "feature_geographic_search",
  "feature_payments",
  "feature_reviews_ratings",
  "provider_email_enabled",
  "provider_sms_enabled",
  "provider_whatsapp_enabled",
  "provider_captcha_enabled",
  "provider_analytics_enabled",
  "provider_payments_enabled",
]);

const STRING_KEYS = new Set(["regional_timezone", "regional_currency", "regional_default_locale"]);

export function validateSettingChange(
  key: string,
  value: unknown,
  env: EnvAvailability,
  currentSettings: Record<string, unknown>
): { ok: boolean; normalized?: unknown; error?: string; affectedFeatures: string[] } {
  const affectedFeatures: string[] = [];

  if (key in NUMERIC_RANGES) {
    const [min, max] = NUMERIC_RANGES[key];
    const isValidNumericInput =
      typeof value === "number" || (typeof value === "string" && value.trim() !== "");
    const num = isValidNumericInput ? Number(value) : NaN;
    if (!Number.isFinite(num) || num < min || num > max) {
      return { ok: false, error: `${key} must be a number between ${min} and ${max}.`, affectedFeatures };
    }
    const normalized = Math.round(num);
    if (key === "lead_response_window_minutes") {
      const expiryHours = Math.round(asNum(currentSettings.lead_expiry_hours, DEFAULT_ADAPTIVE_CONFIG.business.lead_expiry_hours));
      if (normalized > expiryHours * 60) {
        return {
          ok: false,
          error: `lead_response_window_minutes (${normalized}) cannot exceed lead_expiry_hours (${expiryHours}h = ${expiryHours * 60}m).`,
          affectedFeatures,
        };
      }
    }
    if (key === "lead_expiry_hours") {
      const respMins = Math.round(asNum(currentSettings.lead_response_window_minutes, DEFAULT_ADAPTIVE_CONFIG.business.lead_response_window_minutes));
      if (normalized * 60 < respMins) {
        return {
          ok: false,
          error: `lead_expiry_hours (${normalized}h) cannot be shorter than lead_response_window_minutes (${respMins}m).`,
          affectedFeatures,
        };
      }
      const escHours = Math.round(asNum(currentSettings.lead_escalation_hours, DEFAULT_ADAPTIVE_CONFIG.business.lead_escalation_hours));
      if (normalized < escHours) {
        return {
          ok: false,
          error: `lead_expiry_hours (${normalized}h) cannot be shorter than lead_escalation_hours (${escHours}h).`,
          affectedFeatures,
        };
      }
    }
    if (key === "lead_escalation_hours") {
      const expiryHours = Math.round(asNum(currentSettings.lead_expiry_hours, DEFAULT_ADAPTIVE_CONFIG.business.lead_expiry_hours));
      if (normalized > expiryHours) {
        return {
          ok: false,
          error: `lead_escalation_hours (${normalized}h) cannot exceed lead_expiry_hours (${expiryHours}h).`,
          affectedFeatures,
        };
      }
    }
    return { ok: true, normalized, affectedFeatures };
  }

  if (key in ENUM_ALLOWED) {
    const upper = String(value ?? "").trim().toUpperCase();
    if (!ENUM_ALLOWED[key].includes(upper)) {
      return {
        ok: false,
        error: `${key} must be one of: ${ENUM_ALLOWED[key].join(", ")}.`,
        affectedFeatures,
      };
    }
    if (key === "auth_mode") {
      const emailOk = env.emailSmtp && asBool(currentSettings.provider_email_enabled, true);
      const smsOk = env.smsMsg91 && asBool(currentSettings.provider_sms_enabled, true);
      if (upper === "EMAIL_ONLY" && !emailOk) {
        return {
          ok: false,
          error: "Cannot set auth_mode=EMAIL_ONLY while Email (SMTP) provider is disabled or unconfigured.",
          affectedFeatures,
        };
      }
      if (upper === "SMS_ONLY" && !smsOk) {
        return {
          ok: false,
          error: "Cannot set auth_mode=SMS_ONLY while SMS (MSG91) provider is disabled or unconfigured.",
          affectedFeatures,
        };
      }
      if (upper === "BOTH" && (!emailOk || !smsOk)) {
        return {
          ok: false,
          error: "Cannot set auth_mode=BOTH unless BOTH Email (SMTP) and SMS (MSG91) are active.",
          affectedFeatures,
        };
      }
      if (upper === "DISABLED") {
        affectedFeatures.push("student_registration", "tutor_registration", "agency_registration", "lead_generation");
      }
    }
    if (key === "provider_storage_mode" && upper === "S3" && !env.s3) {
      return {
        ok: false,
        error: "S3 storage adapter is not yet implemented in this build; keep LOCAL_PRIVATE.",
        affectedFeatures,
      };
    }
    return { ok: true, normalized: upper, affectedFeatures };
  }

  if (BOOLEAN_KEYS.has(key)) {
    if (typeof value !== "boolean") {
      return { ok: false, error: `${key} must be a boolean (true or false).`, affectedFeatures };
    }
    if (key === "feature_payments" && value && !(env.payments && asBool(currentSettings.provider_payments_enabled, false))) {
      return {
        ok: false,
        error: "Cannot enable feature_payments without payment gateway credentials and provider_payments_enabled=true.",
        affectedFeatures,
      };
    }
    if (key === "feature_student_registration" && !value) {
      affectedFeatures.push("lead_generation");
    }
    if (key === "provider_email_enabled" && !value) affectedFeatures.push("auth_mode", "notifications");
    if (key === "provider_sms_enabled" && !value) affectedFeatures.push("auth_mode", "notifications");
    return { ok: true, normalized: value, affectedFeatures };
  }

  if (STRING_KEYS.has(key)) {
    if (typeof value !== "string" || !value.trim() || value.length > 40) {
      return { ok: false, error: `${key} must be a non-empty string up to 40 characters.`, affectedFeatures };
    }
    const clean = value.trim();
    if (key === "regional_currency" && !/^[A-Z]{3}$/.test(clean)) {
      return { ok: false, error: "regional_currency must be a 3-letter ISO 4217 uppercase code (e.g. INR).", affectedFeatures };
    }
    if (key === "regional_default_locale" && !/^[a-z]{2}(-[A-Z]{2})?$/.test(clean)) {
      return { ok: false, error: "regional_default_locale must be a valid BCP-47 locale (e.g. en-IN).", affectedFeatures };
    }
    if (key === "regional_timezone" && !/^[A-Za-z_]+\/[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)?$/.test(clean)) {
      return { ok: false, error: "regional_timezone must be a valid IANA timezone (e.g. Asia/Kolkata).", affectedFeatures };
    }
    return { ok: true, normalized: clean, affectedFeatures };
  }

  return { ok: false, error: `Unknown setting key: ${key}.`, affectedFeatures };
}
