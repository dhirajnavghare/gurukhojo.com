"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Activity, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { PasswordSecurityCard } from "@/components/PasswordSecurityCard";
import { useRole } from "@/lib/role-context";

type Tab = "HEALTH" | "AUTH" | "FEATURES" | "RULES" | "PROVIDERS" | "AUDIT";

interface FeatureState {
  configured: boolean;
  effective: boolean;
  reason?: string;
}

interface ProviderRow {
  key: string;
  label: string;
  configuredInEnv: boolean;
  enabledByAdmin: boolean;
  active: boolean;
  optional: boolean;
  note: string;
}

interface CapabilitiesPayload {
  effectiveAuthMode: string;
  authChannels: string[];
  emailAuthActive: boolean;
  smsAuthActive: boolean;
  authUnavailableReason: string | null;
  otpLength: number;
  otpTtlSeconds: number;
  otpMaxAttempts: number;
  otpResendCooldownSecs: number;
  sessionExpiryHours: number;
  requireGuardianForMinors: boolean;
  passwordAuthActive?: boolean;
  features: Record<string, FeatureState>;
  providers: ProviderRow[];
  regional: { timezone: string; currency: string; defaultLocale: string };
  warnings: string[];
}

interface AuditEntry {
  id: string;
  action: string;
  entity_id: string | null;
  old_value: unknown;
  new_value: unknown;
  actor_name: string | null;
  created_at: string;
}

const AUTH_NUMERIC_FIELDS = [
  { key: "auth_otp_length", configField: "otpLength" as const, label: "OTP Length (digits)", desc: "4 to 8 digits" },
  { key: "auth_otp_ttl_seconds", configField: "otpTtlSeconds" as const, label: "OTP Expiry (seconds)", desc: "60 to 900 seconds" },
  { key: "auth_otp_max_attempts", configField: "otpMaxAttempts" as const, label: "Max Verification Attempts", desc: "1 to 3 attempts (enforced by database CHECK constraint)" },
  { key: "auth_otp_resend_cooldown_secs", configField: "otpResendCooldownSecs" as const, label: "Resend Cooldown (seconds)", desc: "15 to 300 seconds" },
  { key: "auth_session_expiry_hours", configField: "sessionExpiryHours" as const, label: "Session Lifetime (hours)", desc: "1 to 168 hours" },
];

interface ResolvedConfigNumbers {
  auth?: Partial<Record<"otpLength" | "otpTtlSeconds" | "otpMaxAttempts" | "otpResendCooldownSecs" | "sessionExpiryHours", number>>;
  business?: Record<string, number>;
}

const BUSINESS_RULES = [
  { key: "lead_response_window_minutes", label: "Lead Response Window (minutes)", desc: "Minutes a tutor has to accept or reject an assigned lead" },
  { key: "lead_escalation_hours", label: "4-Hour Escalation Alert (hours)", desc: "Hours without acceptance before escalating to Main Admin" },
  { key: "lead_stale_accepted_hours", label: "Stagnant Accepted Flag (hours)", desc: "Hours an accepted lead can sit idle before flagging" },
  { key: "lead_expiry_hours", label: "Unmatched Lead Expiry (hours)", desc: "Hours before closing an unmatched lead as NO_TUTOR_FOUND" },
  { key: "match_radius_km", label: "Match Radius (km)", desc: "Great-circle hard-filter radius in kilometres" },
  { key: "tutor_cooldown_hourly_max", label: "Tutor Hourly Lead Cap", desc: "Max leads offered to a tutor per 60-minute window" },
  { key: "tutor_cooldown_daily_max", label: "Tutor Daily Lead Cap (IST)", desc: "Max leads offered per calendar day" },
  { key: "tutor_inactivity_days", label: "Inactivity Threshold (days)", desc: "Days without login before setting is_inactive = 1" },
  { key: "tutor_busy_max_hours", label: "Max Busy Duration (hours)", desc: "Hours before busy_expiry clears BUSY back to AVAILABLE" },
  { key: "complaint_suspension_threshold", label: "Complaint Suspension Threshold", desc: "Verified complaints within 90 days before automatic suspension" },
  { key: "ocr_min_confidence", label: "OCR Min Confidence (%)", desc: "Threshold below which docs route to manual redaction queue" },
  { key: "otp_hourly_limit", label: "OTP Rate Limit / Hour", desc: "Max OTP requests per destination per hour" },
  { key: "lead_submit_hourly_limit", label: "Lead Submit Rate Limit / Hour", desc: "Max lead submissions per student per hour" },
  { key: "student_pii_retention_months", label: "Student PII Retention (months)", desc: "Months after lead closure before anonymising student PII" },
  { key: "audit_log_retention_months", label: "Audit Log Retention (months)", desc: "Active audit log retention period before cold-storage archival" },
];

const FEATURE_LABELS: Record<string, string> = {
  student_registration: "Student Registration & Verification",
  tutor_registration: "Tutor Registration & Onboarding",
  agency_registration: "Agency Creation & Onboarding",
  guest_browsing: "Anonymous Guest Browsing",
  tutor_document_verification: "Tutor Document Verification",
  lead_generation: "Tuition Requirement / Lead Submission",
  tutor_contact_visibility: "Contact Reveal After Acceptance",
  notifications: "Outbound Notifications (Email/SMS/WhatsApp)",
  geographic_search: "Geographic / Area Search Filter",
  payments: "Online Payments (Requires Gateway)",
  reviews_ratings: "Post-Class Reviews & Ratings",
};

const PROVIDER_TOGGLE_KEYS: Record<string, string> = {
  email: "provider_email_enabled",
  sms: "provider_sms_enabled",
  whatsapp: "provider_whatsapp_enabled",
  captcha: "provider_captcha_enabled",
  analytics: "provider_analytics_enabled",
  payments: "provider_payments_enabled",
};

export default function AdminSettingsPage() {
  const { showToast } = useRole();
  const [tab, setTab] = useState<Tab>("HEALTH");
  const [raw, setRaw] = useState<Record<string, unknown>>({});
  const [resolvedConfig, setResolvedConfig] = useState<ResolvedConfigNumbers | null>(null);
  const [caps, setCaps] = useState<CapabilitiesPayload | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; detail: string }>>({});
  const [numericDrafts, setNumericDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/config", { credentials: "same-origin" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Unable to load configuration.");
        return;
      }
      setRaw(body?.raw || {});
      setResolvedConfig(body?.config || null);
      setCaps(body?.capabilities || null);
      setAuditLogs(Array.isArray(body?.audit_logs) ? body.audit_logs : []);
    } catch {
      setError("Network error loading configuration.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const saveSetting = async (key: string, value: unknown) => {
    const isHighRiskDisable =
      (key === "auth_mode" && value === "DISABLED") ||
      (key === "auth_require_guardian_for_minors" && value === false) ||
      (key === "feature_student_registration" && value === false) ||
      (key.startsWith("provider_") && key.endsWith("_enabled") && value === false);
    if (
      isHighRiskDisable &&
      !window.confirm(
        `Change "${key}" to ${JSON.stringify(value)}? This takes effect immediately across the live platform.`
      )
    ) {
      return;
    }
    setError(null);
    setSavingKey(key);
    try {
      const res = await fetch("/api/v1/admin/config", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setting_key: key, setting_value: value }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || `Failed to save ${key}.`);
        return;
      }
      setRaw((prev) => ({ ...prev, [key]: body.setting_value }));
      if (body.capabilities) setCaps(body.capabilities);
      const impacted =
        Array.isArray(body.affected_features) && body.affected_features.length > 0
          ? ` (Affects: ${body.affected_features.join(", ")})`
          : "";
      setNumericDrafts((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      showToast(`Saved ${key}${impacted}`);
      await loadConfig();
    } catch {
      setError(`Network error saving ${key}.`);
    } finally {
      setSavingKey(null);
    }
  };

  const rollbackSetting = async (auditLogId: string) => {
    if (!window.confirm("Roll back this setting to its previous value? This takes effect immediately.")) {
      return;
    }
    setError(null);
    setSavingKey(auditLogId);
    try {
      const res = await fetch("/api/v1/admin/config/rollback", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audit_log_id: auditLogId }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Rollback failed.");
        return;
      }
      setNumericDrafts((prev) => {
        const k = String(body.setting_key || "");
        if (!k || !(k in prev)) return prev;
        const next = { ...prev };
        delete next[k];
        return next;
      });
      showToast(`Rolled back ${body.setting_key} to ${JSON.stringify(body.restored_value)}.`);
      await loadConfig();
    } catch {
      setError("Network error during rollback.");
    } finally {
      setSavingKey(null);
    }
  };

  const testProvider = async (providerKey: string) => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/providers/test", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: providerKey }),
      });
      const body = await res.json().catch(() => null);
      if (body) {
        setTestResults((prev) => ({ ...prev, [providerKey]: { ok: Boolean(body.ok), detail: String(body.detail || "") } }));
      } else if (!res.ok) {
        setTestResults((prev) => ({
          ...prev,
          [providerKey]: { ok: false, detail: `Provider check failed (HTTP ${res.status}).` },
        }));
      }
    } catch {
      setTestResults((prev) => ({ ...prev, [providerKey]: { ok: false, detail: "Network error." } }));
    }
  };

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: "HEALTH", label: "Capabilities & Health" },
    { key: "AUTH", label: "Authentication" },
    { key: "FEATURES", label: "Feature Flags" },
    { key: "RULES", label: "Business Rules" },
    { key: "PROVIDERS", label: "Providers" },
    { key: "AUDIT", label: `Audit & Rollback (${auditLogs.length})` },
  ];

  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader
        title="Platform Settings"
        description="Configure sign-in channels, feature flags, business rules, and connected services live — no redeploy needed."
        breadcrumbs={[
          { label: "Admin Dashboard", href: "/admin" },
          { label: "Platform Settings" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-sm text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="gk-tab-bar">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`gk-tab ${tab === t.key ? "gk-tab-active" : ""}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="gk-card p-8 text-center text-xs text-[var(--mid)]">
          Loading configuration…
        </div>
      ) : (
        <>
          {tab === "HEALTH" && caps && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="gk-card p-4 space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--mid)] uppercase">Effective Auth Mode</div>
                  <div className="text-lg font-extrabold text-[var(--brand)]">{caps.effectiveAuthMode}</div>
                  <div className="text-xs text-[var(--mid)]">
                    Active: {caps.authChannels.length > 0 ? caps.authChannels.join(", ") : "None (fail-closed)"}
                  </div>
                </div>
                <div className="gk-card p-4 space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--mid)] uppercase">OTP Policy</div>
                  <div className="text-lg font-extrabold text-[var(--dark)]">
                    {caps.otpLength}-digit · {Math.round(caps.otpTtlSeconds / 60)}m TTL
                  </div>
                  <div className="text-xs text-[var(--mid)]">
                    Max {caps.otpMaxAttempts} attempts · {caps.otpResendCooldownSecs}s cooldown
                  </div>
                </div>
                <div className="gk-card p-4 space-y-1">
                  <div className="text-[11px] font-semibold text-[var(--mid)] uppercase">Regional Defaults</div>
                  <div className="text-lg font-extrabold text-[var(--dark)]">
                    {caps.regional.currency} · {caps.regional.defaultLocale}
                  </div>
                  <div className="text-xs text-[var(--mid)]">{caps.regional.timezone}</div>
                </div>
              </div>

              {caps.warnings.length > 0 && (
                <div className="gk-card p-4 border-l-4 border-l-[var(--amber)] space-y-1.5">
                  <div className="text-xs font-bold text-[var(--amber)]">Configuration Warnings</div>
                  {caps.warnings.map((w, i) => (
                    <div key={i} className="text-xs text-[var(--dark3)]">• {w}</div>
                  ))}
                </div>
              )}

              <div className="gk-card p-5 space-y-3">
                <h2 className="text-sm font-bold text-[var(--dark)] flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-[var(--brand)]" /> Provider Readiness (Secrets Never Exposed)
                </h2>
                <div className="divide-y divide-[var(--border)]">
                  {caps.providers.map((p) => (
                    <div key={p.key} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="font-bold text-[var(--dark)] flex items-center gap-2">
                          <span>{p.label}</span>
                          <StatusBadge variant={p.active ? "green" : p.configuredInEnv ? "amber" : "gray"}>
                            {p.active ? "Active" : p.configuredInEnv ? "Disabled by Admin" : "Not Configured"}
                          </StatusBadge>
                        </div>
                        <div className="text-[var(--mid)] mt-0.5">{p.note}</div>
                        {testResults[p.key] && (
                          <div className={`mt-1 font-medium ${testResults[p.key].ok ? "text-[var(--green)]" : "text-[var(--amber)]"}`}>
                            Test: {testResults[p.key].detail}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => testProvider(p.key)}
                        className="gk-btn-outline gk-btn-sm"
                      >
                        Test Connection
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === "AUTH" && (
            <div className="gk-card divide-y divide-[var(--border)]">
              <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-[var(--dark)]">Authentication Mode</div>
                  <div className="text-xs text-[var(--mid)]">
                    AUTO adapts cleanly to configured providers (Email-only today; Both once MSG91 is active).
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Authentication mode"
                    className="gk-input text-xs w-44"
                    value={String(raw.auth_mode || "AUTO")}
                    onChange={(e) => saveSetting("auth_mode", e.target.value)}
                  >
                    <option value="AUTO">AUTO (Recommended)</option>
                    <option value="EMAIL_ONLY">EMAIL_ONLY</option>
                    <option value="SMS_ONLY">SMS_ONLY</option>
                    <option value="EITHER">EITHER</option>
                    <option value="BOTH">BOTH</option>
                    <option value="DISABLED">DISABLED</option>
                  </select>
                </div>
              </div>

              <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-[var(--dark)]">Require Guardian Consent for Minors (&lt; 18)</div>
                  <div className="text-xs text-[var(--mid)]">Keep enabled for DPDP Act 2023 child-data compliance.</div>
                </div>
                <button
                  type="button"
                  onClick={() => saveSetting("auth_require_guardian_for_minors", !(raw.auth_require_guardian_for_minors !== false))}
                  className="gk-btn-outline gk-btn-sm"
                >
                  {raw.auth_require_guardian_for_minors !== false ? "Enabled (Click to Disable)" : "Disabled (Click to Enable)"}
                </button>
              </div>

              <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-[var(--dark)]">Optional Password Sign-In &amp; Email Reset (scrypt)</div>
                  <div className="text-xs text-[var(--mid)]">
                    Adds password login alongside OTP without native dependencies. Requires Migration 007; reset emails require SMTP.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => saveSetting("auth_password_enabled", !(raw.auth_password_enabled === true))}
                  className="gk-btn-outline gk-btn-sm"
                >
                  {raw.auth_password_enabled === true ? "Enabled (Click to Disable)" : "Disabled (Click to Enable)"}
                </button>
              </div>

              {AUTH_NUMERIC_FIELDS.map((f) => {
                const baseVal =
                  raw[f.key] !== undefined ? String(raw[f.key]) : String(resolvedConfig?.auth?.[f.configField] ?? "");
                const draftVal = numericDrafts[f.key] ?? baseVal;
                const parsedVal = Number(draftVal);
                return (
                <div key={f.key} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-bold text-[var(--dark)]">{f.label}</div>
                    <div className="text-xs text-[var(--mid)]">{f.desc}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={f.label}
                      type="number"
                      className="gk-input w-24 text-center font-mono text-sm"
                      value={draftVal}
                      onChange={(e) => setNumericDrafts((p) => ({ ...p, [f.key]: e.target.value }))}
                    />
                    <button
                      type="button"
                      disabled={savingKey === f.key || draftVal.trim() === "" || !Number.isFinite(parsedVal)}
                      onClick={() => saveSetting(f.key, parsedVal)}
                      className="gk-btn-primary text-xs py-2"
                    >
                      <Save className="w-3.5 h-3.5" /> Save
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}

          {tab === "FEATURES" && caps && (
            <div className="gk-card divide-y divide-[var(--border)]">
              {Object.entries(caps.features).map(([key, state]) => (
                <div key={key} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex-1 min-w-[220px]">
                    <div className="text-sm font-bold text-[var(--dark)] flex items-center gap-2">
                      <span>{FEATURE_LABELS[key] || key}</span>
                      <StatusBadge variant={state.effective ? "green" : state.configured ? "amber" : "gray"}>
                        {state.effective ? "Active" : state.configured ? "Blocked by Dependency" : "Disabled"}
                      </StatusBadge>
                    </div>
                    {state.reason && <div className="text-xs text-[var(--amber)] mt-0.5">{state.reason}</div>}
                    <code className="text-[10px] text-[var(--muted)]">feature_{key}</code>
                  </div>
                  <button
                    type="button"
                    disabled={savingKey === `feature_${key}`}
                    onClick={() => saveSetting(`feature_${key}`, !state.configured)}
                    className="gk-btn-outline gk-btn-sm"
                  >
                    {state.configured ? "Disable" : "Enable"}
                  </button>
                </div>
              ))}
            </div>
          )}

          {tab === "RULES" && (
            <div className="gk-card divide-y divide-[var(--border)]">
              {BUSINESS_RULES.map((s) => {
                const baseVal =
                  raw[s.key] !== undefined ? String(raw[s.key]) : String(resolvedConfig?.business?.[s.key] ?? "");
                const draftVal = numericDrafts[s.key] ?? baseVal;
                const parsedVal = Number(draftVal);
                return (
                <div key={s.key} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex-1 min-w-[220px]">
                    <div className="text-sm font-bold text-[var(--dark)]">{s.label}</div>
                    <div className="text-xs text-[var(--mid)]">{s.desc}</div>
                    <code className="text-[10px] text-[var(--muted)]">{s.key}</code>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={s.label}
                      type="number"
                      className="gk-input w-24 text-center font-mono text-sm"
                      value={draftVal}
                      onChange={(e) => setNumericDrafts((p) => ({ ...p, [s.key]: e.target.value }))}
                    />
                    <button
                      type="button"
                      disabled={savingKey === s.key || draftVal.trim() === "" || !Number.isFinite(parsedVal)}
                      onClick={() => saveSetting(s.key, parsedVal)}
                      className="gk-btn-primary text-xs py-2"
                    >
                      <Save className="w-3.5 h-3.5" /> Save
                    </button>
                  </div>
                </div>
                );
              })}
            </div>
          )}

          {tab === "PROVIDERS" && caps && (
            <div className="gk-card divide-y divide-[var(--border)]">
              {caps.providers.map((p) => {
                const toggleKey = PROVIDER_TOGGLE_KEYS[p.key];
                return (
                  <div key={p.key} className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-bold text-[var(--dark)] flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[var(--brand)]" />
                        <span>{p.label}</span>
                        <StatusBadge variant={p.active ? "green" : "gray"}>
                          {p.active ? "Active" : "Inactive"}
                        </StatusBadge>
                      </div>
                      <div className="text-xs text-[var(--mid)]">{p.note}</div>
                    </div>
                    {toggleKey ? (
                      <button
                        type="button"
                        disabled={savingKey === toggleKey}
                        onClick={() => saveSetting(toggleKey, !p.enabledByAdmin)}
                        className="gk-btn-outline gk-btn-sm"
                      >
                        {p.enabledByAdmin ? "Disable Provider" : "Enable Provider"}
                      </button>
                    ) : (
                      <span className="text-xs text-[var(--mid)]">Controlled via environment</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === "AUDIT" && (
            <div className="gk-card overflow-x-auto">
              {auditLogs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--mid)]">
                  No configuration changes recorded yet.
                </div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Setting</th>
                      <th className="py-2.5 px-4">Change</th>
                      <th className="py-2.5 px-4">Actor</th>
                      <th className="py-2.5 px-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-3 px-4 font-mono text-[11px]">
                          {String(log.created_at).slice(0, 19).replace("T", " ")}
                        </td>
                        <td className="py-3 px-4 font-mono font-semibold">{log.entity_id || "—"}</td>
                        <td className="py-3 px-4 text-[var(--dark3)]">
                          {log.old_value ? JSON.stringify(log.old_value) : "—"} →{" "}
                          {log.new_value ? JSON.stringify(log.new_value) : "—"}
                        </td>
                        <td className="py-3 px-4">{log.actor_name || "Admin"}</td>
                        <td className="py-3 px-4">
                          {log.action === "SETTING_UPDATED" &&
                            log.old_value !== null &&
                            log.old_value !== undefined &&
                            !(typeof log.old_value === "object" && (log.old_value as { value?: unknown }).value === null) && (
                            <button
                              type="button"
                              disabled={savingKey === log.id}
                              onClick={() => rollbackSetting(log.id)}
                              className="gk-btn-outline gk-btn-sm"
                            >
                              <RotateCcw className="w-3 h-3" /> Rollback
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}

      <PasswordSecurityCard />
    </div>
  );
}
