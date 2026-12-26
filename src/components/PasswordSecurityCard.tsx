"use client";

import React, { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, ShieldCheck } from "lucide-react";
import { fetchCapabilities } from "@/lib/api";
import { useRole } from "@/lib/role-context";

/**
 * Reusable Set / Change Password card backed by POST /api/v1/auth/password/set.
 * Renders only when optional password authentication is enabled by Admin AND
 * the signed-in account has a verified email address.
 */
export function PasswordSecurityCard() {
  const { showToast } = useRole();
  const [visible, setVisible] = useState(false);
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [hasEmail, setHasEmail] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchCapabilities(),
      fetch("/api/v1/auth/session", { credentials: "same-origin", cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([caps, sess]) => {
      if (!active || !caps?.password_auth_enabled || !sess) return;
      const session = sess as { email?: string | null; password_configured?: boolean };
      setHasEmail(Boolean(session.email));
      setPasswordConfigured(Boolean(session.password_configured));
      setVisible(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!visible || !hasEmail) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (passwordConfigured && !currentPassword) {
      setError("Enter your current password to confirm this change.");
      return;
    }
    if (newPassword.length < 10) {
      setError("New password must be at least 10 characters with letters and a number or symbol.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/v1/auth/password/set", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(passwordConfigured ? { current_password: currentPassword } : {}),
          new_password: newPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(data.message || "Could not update password.");
        return;
      }
      setPasswordConfigured(true);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showToast(data.message || "Password saved. Other sessions have been signed out.");
    } catch {
      setError("Network error updating password.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="gk-card p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--brand)]" />
          <h2 className="text-base font-bold text-[var(--dark)]">
            {passwordConfigured ? "Change Account Password" : "Set an Optional Password"}
          </h2>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowPwd((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mid)] hover:text-[var(--brand)] cursor-pointer"
          >
            {showPwd ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showPwd ? "Hide" : "Show"}
          </button>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--green)]">
            <ShieldCheck className="w-3.5 h-3.5" />
            {passwordConfigured ? "Configured" : "One-time code only"}
          </span>
        </div>
      </div>
      <p className="text-sm text-[var(--mid)]">
        Use at least 10 characters with letters and a number or symbol. Saving signs out your other devices.
      </p>

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-sm text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className={`grid gap-3 ${passwordConfigured ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        {passwordConfigured && (
          <div>
            <label htmlFor="pwd-current" className="gk-label">
              Current Password
            </label>
            <input
              id="pwd-current"
              type={showPwd ? "text" : "password"}
              autoComplete="current-password"
              className="gk-input"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
            />
          </div>
        )}
        <div>
          <label htmlFor="pwd-new" className="gk-label">
            New Password
          </label>
          <input
            id="pwd-new"
            type={showPwd ? "text" : "password"}
            autoComplete="new-password"
            className="gk-input"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Min 10 characters"
          />
        </div>
        <div>
          <label htmlFor="pwd-confirm" className="gk-label">
            Confirm Password
          </label>
          <input
            id="pwd-confirm"
            type={showPwd ? "text" : "password"}
            autoComplete="new-password"
            className="gk-input"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat new password"
          />
        </div>
      </div>

      <button type="submit" disabled={saving} className="gk-btn-outline">
        {saving ? "Saving…" : passwordConfigured ? "Update Password" : "Save Password"}
      </button>
    </form>
  );
}
