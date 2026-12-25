"use client";

import React, { useEffect, useState } from "react";
import { Save, Settings } from "lucide-react";
import { useRole } from "@/lib/role-context";

const INITIAL_SETTINGS = [
  { key: "lead_response_window_minutes", label: "Lead Response Window (minutes)", value: 30, desc: "Minutes a tutor has to accept or reject an assigned lead" },
  { key: "lead_escalation_hours", label: "4-Hour Escalation Alert (hours)", value: 4, desc: "Hours without acceptance before escalating to Main Admin" },
  { key: "lead_stale_accepted_hours", label: "Stagnant Accepted Flag (hours)", value: 72, desc: "Hours an accepted lead can sit idle before flagging" },
  { key: "lead_expiry_hours", label: "Unmatched Lead Expiry (hours)", value: 24, desc: "Hours before closing an unmatched lead as NO_TUTOR_FOUND" },
  { key: "match_radius_km", label: "Match Radius (km)", value: 5, desc: "Great-circle hard-filter radius in kilometres" },
  { key: "tutor_cooldown_hourly_max", label: "Tutor Hourly Lead Cap", value: 3, desc: "Max leads offered to a tutor per 60-minute window" },
  { key: "tutor_cooldown_daily_max", label: "Tutor Daily Lead Cap (IST)", value: 20, desc: "Max leads offered per calendar day (Asia/Kolkata)" },
  { key: "tutor_inactivity_days", label: "Inactivity Threshold (days)", value: 90, desc: "Days without login before setting is_inactive = 1" },
  { key: "tutor_busy_max_hours", label: "Max Busy Duration (hours)", value: 24, desc: "Hours before busy_expiry clears BUSY back to AVAILABLE" },
  { key: "complaint_suspension_threshold", label: "Complaint Suspension Threshold", value: 3, desc: "Verified complaints within 90 days before automatic suspension" },
  { key: "ocr_min_confidence", label: "OCR Min Confidence (%)", value: 90, desc: "Threshold below which docs route to manual redaction queue" },
  { key: "otp_hourly_limit", label: "OTP Rate Limit / Hour", value: 5, desc: "Max OTP requests per mobile per hour" },
  { key: "lead_submit_hourly_limit", label: "Lead Submit Rate Limit / Hour", value: 3, desc: "Max lead submissions per mobile per hour" },
  { key: "student_pii_retention_months", label: "Student PII Retention (months)", value: 12, desc: "Months after lead closure before anonymising student PII" },
  { key: "audit_log_retention_months", label: "Audit Log Retention (months)", value: 12, desc: "Active audit log retention period before cold-storage archival" },
];

export default function AdminSettingsPage() {
  const { showToast } = useRole();
  const [values, setValues] = useState<Record<string, number>>(
    Object.fromEntries(INITIAL_SETTINGS.map((s) => [s.key, s.value]))
  );
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/admin/settings", { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.json().catch(() => null);
          setError(body?.message || "Unable to load settings.");
          return;
        }
        const data = await r.json();
        if (!data?.settings || !Array.isArray(data.settings)) return;
        const next: Record<string, number> = {};
        for (const s of data.settings) {
          const parsed = Number(s.setting_value);
          if (Number.isFinite(parsed)) next[s.setting_key] = parsed;
        }
        setValues((prev) => ({ ...prev, ...next }));
      })
      .catch(() => {
        setError("Network error loading settings.");
      });
  }, []);

  const handleSave = async (key: string) => {
    setError(null);
    setSavingKey(key);
    try {
      const res = await fetch("/api/v1/admin/settings", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setting_key: key, setting_value: values[key] }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || `Failed to save ${key}.`);
        return;
      }
      showToast(`Saved ${key} = ${values[key]}`);
    } catch {
      setError(`Network error saving ${key}.`);
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)] flex items-center gap-2">
          <Settings className="w-6 h-6 text-[var(--brand)]" />
          Platform Settings
        </h1>
        <p className="text-sm text-[var(--mid)]">
          System-wide thresholds stored in <code>platform_settings</code>.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="gk-card divide-y divide-[var(--border)]">
        {INITIAL_SETTINGS.map((s) => (
          <div key={s.key} className="p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[220px]">
              <div className="text-sm font-bold text-[var(--dark)]">{s.label}</div>
              <div className="text-xs text-[var(--mid)]">{s.desc}</div>
              <code className="text-[10px] text-[var(--muted)]">{s.key}</code>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                className="gk-input w-24 text-center font-mono text-sm"
                value={values[s.key]}
                onChange={(e) => setValues((p) => ({ ...p, [s.key]: Number(e.target.value) }))}
              />
              <button
                type="button"
                disabled={savingKey === s.key}
                onClick={() => handleSave(s.key)}
                className="gk-btn-primary text-xs py-2"
              >
                <Save className="w-3.5 h-3.5" />
                {savingKey === s.key ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
