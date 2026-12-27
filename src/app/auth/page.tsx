"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, Mail, ShieldCheck, Smartphone } from "lucide-react";
import { fetchCapabilities, requestOtp, verifyOtp, type PublicCapabilities } from "@/lib/api";
import { ROLE_META, useRole } from "@/lib/role-context";
import { isPreviewModeEnabled } from "@/lib/env";
import type { OtpPurpose, UserRole } from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolvePurposeFromParams(searchParams: { get(name: string): string | null }): OtpPurpose {
  const rawPurpose = searchParams.get("purpose")?.toUpperCase();
  if (rawPurpose === "REGISTRATION" || rawPurpose === "LEAD_SUBMIT" || rawPurpose === "LOGIN") {
    return rawPurpose;
  }
  const nextParam = searchParams.get("next") || "";
  if (nextParam === "/tutor/wizard" || nextParam.startsWith("/tutor/wizard?")) {
    return "REGISTRATION";
  }
  return "LOGIN";
}

function AuthPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setRole, setStudentSessionMode, showToast } = useRole();

  const [caps, setCaps] = useState<PublicCapabilities | null>(null);
  const [authView, setAuthView] = useState<"OTP" | "PASSWORD" | "FORGOT" | "RESET">("OTP");
  const [channel, setChannel] = useState<"EMAIL" | "SMS">("SMS");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [purpose, setPurpose] = useState<OtpPurpose>(() => resolvePurposeFromParams(searchParams));
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [declaredAge, setDeclaredAge] = useState("20");
  const [consent, setConsent] = useState(false);
  const [otp, setOtp] = useState("");
  const [secondaryOtp, setSecondaryOtp] = useState("");
  const [guardianMobile, setGuardianMobile] = useState("");
  const [guardianEmail, setGuardianEmail] = useState("");
  const [guardianOtp, setGuardianOtp] = useState("");
  const [attemptsLeft, setAttemptsLeft] = useState(3);
  const [countdown, setCountdown] = useState(300);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isPreview = isPreviewModeEnabled();

  useEffect(() => {
    const rt = searchParams.get("reset_token");
    if (rt) {
      setResetToken(rt);
      setAuthView("RESET");
      // Scrub sensitive one-time token from address bar/history & same-origin Referer
      if (typeof window !== "undefined") {
        const clean = new URL(window.location.href);
        clean.searchParams.delete("reset_token");
        window.history.replaceState(null, "", `${clean.pathname}${clean.search}${clean.hash}`);
      }
    }
    setPurpose(resolvePurposeFromParams(searchParams));
  }, [searchParams]);

  useEffect(() => {
    let active = true;
    fetchCapabilities().then((data) => {
      if (!active || !data) return;
      setCaps(data);
      if (data.email_auth_enabled && !data.sms_auth_enabled) setChannel("EMAIL");
      else if (data.sms_auth_enabled && !data.email_auth_enabled) setChannel("SMS");
      else if (data.email_auth_enabled) setChannel("EMAIL");
      setCountdown(data.otp_ttl_seconds || 300);
      setPurpose((current) => {
        if (isPreview || data.auth_mode === "DISABLED") return current;
        if (current === "REGISTRATION" && data.features.tutor_registration === false) return "LOGIN";
        if (current === "LEAD_SUBMIT" && data.features.student_registration === false) return "LOGIN";
        return current;
      });
    });
    return () => {
      active = false;
    };
  }, [isPreview]);

  useEffect(() => {
    if (step !== 2 || countdown <= 0) return;
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [step, countdown]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  const otpLength = caps?.otp_length ?? 6;
  const passwordEnabled = Boolean(caps?.password_auth_enabled);
  const requiresBothChannels = caps?.auth_mode === "BOTH";
  const otpAuthDisabled = Boolean(caps && caps.auth_mode === "DISABLED" && !isPreview);
  const authDisabled = otpAuthDisabled && !passwordEnabled;
  const showChannelToggle = Boolean(caps?.email_auth_enabled && caps?.sms_auth_enabled);
  const requireGuardian = caps?.require_guardian_for_minors ?? true;
  const isMinor =
    requireGuardian &&
    (declaredAge.trim() === "" || !Number.isFinite(Number(declaredAge)) || Number(declaredAge) < 18);
  const isRegistrationOrLead = purpose === "LEAD_SUBMIT" || purpose === "REGISTRATION";
  const needsGuardianStep = purpose === "LEAD_SUBMIT" && isMinor;
  const stepperSteps = needsGuardianStep ? [1, 2, 3] : [1, 2];
  const studentRegEnabled = caps
    ? isPreview || caps.auth_mode === "DISABLED" || caps.features.student_registration !== false
    : true;
  const tutorRegEnabled = caps
    ? isPreview || caps.auth_mode === "DISABLED" || caps.features.tutor_registration !== false
    : true;

  const mm = String(Math.floor(countdown / 60)).padStart(2, "0");
  const ss = String(countdown % 60).padStart(2, "0");

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (authDisabled || otpAuthDisabled) {
      setError(caps?.auth_unavailable_reason || "One-time code verification is temporarily unavailable.");
      return;
    }
    const target = channel === "EMAIL" ? email.trim().toLowerCase() : mobile.trim();
    if (channel === "EMAIL" && !EMAIL_RE.test(target)) {
      setError("Enter a valid email address.");
      return;
    }
    if (channel === "SMS" && !/^[6-9]\d{9}$/.test(target)) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    if (requiresBothChannels) {
      const altChannel: "EMAIL" | "SMS" = channel === "EMAIL" ? "SMS" : "EMAIL";
      const altTarget = altChannel === "EMAIL" ? email.trim().toLowerCase() : mobile.trim();
      if (altChannel === "EMAIL" && !EMAIL_RE.test(altTarget)) {
        setError("Both email and mobile verification are required — enter a valid email address.");
        return;
      }
      if (altChannel === "SMS" && !/^[6-9]\d{9}$/.test(altTarget)) {
        setError("Both email and mobile verification are required — enter a valid 10-digit Indian mobile number.");
        return;
      }
    }
    if ((purpose === "LEAD_SUBMIT" || purpose === "REGISTRATION") && !consent) {
      setError("Explicit DPDP Act 2023 consent is required.");
      return;
    }
    if (purpose === "REGISTRATION" && (declaredAge.trim() === "" || Number(declaredAge) < 18)) {
      setError("Tutors must be at least 18 years old to register on GuruKhojo.");
      return;
    }

    setLoading(true);
    try {
      const res = await requestOtp(target, purpose, channel);
      if (requiresBothChannels && !isPreview) {
        const altChannel: "EMAIL" | "SMS" = channel === "EMAIL" ? "SMS" : "EMAIL";
        const altTarget = altChannel === "EMAIL" ? email.trim().toLowerCase() : mobile.trim();
        if (altTarget) {
          await requestOtp(altTarget, purpose, altChannel);
        }
      }
      setCountdown(res.ttl_seconds ?? caps?.otp_ttl_seconds ?? 300);
      setResendCooldown(res.resend_cooldown_secs ?? caps?.otp_resend_cooldown_secs ?? 45);
      setAttemptsLeft(3);
      setStep(2);
      showToast(
        isPreview
          ? `OTP requested (preview mode code: ${"12345678".slice(0, otpLength)}).`
          : channel === "EMAIL"
          ? "Verification code sent to your email address."
          : "Verification code sent to your mobile number."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handleSendGuardianOtp = async () => {
    setError(null);
    const gTarget = channel === "EMAIL" ? guardianEmail.trim().toLowerCase() : guardianMobile.trim();
    const primaryTarget = channel === "EMAIL" ? email.trim().toLowerCase() : mobile.trim();
    if (channel === "EMAIL" && !EMAIL_RE.test(gTarget)) {
      setError("Enter a valid parent/guardian email address.");
      return;
    }
    if (channel === "SMS" && !/^[6-9]\d{9}$/.test(gTarget)) {
      setError("Enter a valid 10-digit parent/guardian mobile number.");
      return;
    }
    if (gTarget && gTarget === primaryTarget) {
      setError(
        `Parent/guardian ${channel === "EMAIL" ? "email address" : "mobile number"} must be different from the student's.`
      );
      return;
    }
    setLoading(true);
    try {
      await requestOtp(gTarget, "PARENTAL_CONSENT", channel);
      setResendCooldown(caps?.otp_resend_cooldown_secs ?? 45);
      showToast("Guardian verification code sent.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send guardian code.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (attemptsLeft <= 0) {
      setError("Maximum attempts reached — please request a new code.");
      return;
    }
    if (step === 2 && isMinor && !guardianOtp.trim() && purpose === "LEAD_SUBMIT") {
      if (otp.trim().length !== otpLength) {
        setError(`Enter your ${otpLength}-digit verification code before continuing to guardian consent.`);
        return;
      }
      setStep(3);
      return;
    }
    if (otp.trim().length !== otpLength) {
      setError(`Enter your complete ${otpLength}-digit verification code.`);
      return;
    }
    if (requiresBothChannels && secondaryOtp.trim().length !== otpLength) {
      setError(`Enter the complete ${otpLength}-digit secondary verification code.`);
      return;
    }
    if (step === 3 && needsGuardianStep && guardianOtp.trim().length !== otpLength) {
      setError(`Enter the complete ${otpLength}-digit parent/guardian verification code.`);
      return;
    }
    setLoading(true);
    try {
      const res = await verifyOtp({
        ...(channel === "EMAIL"
          ? { email: email.trim().toLowerCase(), channel: "EMAIL" as const }
          : { mobile: mobile.trim(), channel: "SMS" as const }),
        ...(requiresBothChannels
          ? {
              email: email.trim().toLowerCase(),
              mobile: mobile.trim(),
              secondary_otp_code: secondaryOtp.trim(),
            }
          : {}),
        otp_code: otp.trim(),
        purpose,
        consent_accepted: isRegistrationOrLead ? consent : false,
        ...(isRegistrationOrLead
          ? {
              declared_age: Number(declaredAge),
              full_name: fullName.trim() || undefined,
            }
          : {}),
        guardian_mobile: needsGuardianStep && channel === "SMS" ? guardianMobile.trim() : undefined,
        guardian_email: needsGuardianStep && channel === "EMAIL" ? guardianEmail.trim().toLowerCase() : undefined,
        guardian_channel: needsGuardianStep ? channel : undefined,
        guardian_otp_code: needsGuardianStep ? guardianOtp.trim() : undefined,
      });
      const mappedRole = (res.role as UserRole) || "STUDENT";
      setRole(mappedRole);
      if (mappedRole === "STUDENT") setStudentSessionMode("OTP_TEMP");
      showToast(`Signed in as ${ROLE_META[mappedRole]?.label ?? mappedRole}`);
      const safeNext = parseSafeNext();
      router.push(safeNext ?? ROLE_META[mappedRole]?.homePath ?? "/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid verification code.";
      if (/incorrect/i.test(msg)) {
        setAttemptsLeft((a) => Math.max(0, a - 1));
      } else if (/maximum verification attempts/i.test(msg)) {
        setAttemptsLeft(0);
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail) || !password) {
      setError("Enter a valid email address and password.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/password/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const data = (await res.json().catch(() => ({}))) as { role?: UserRole; message?: string };
      if (!res.ok) {
        setError(data.message || "Invalid email or password.");
        return;
      }
      const mappedRole = data.role || "STUDENT";
      setRole(mappedRole);
      showToast(`Signed in as ${ROLE_META[mappedRole]?.label ?? mappedRole}`);
      const safeNext = parseSafeNext();
      router.push(safeNext ?? ROLE_META[mappedRole]?.homePath ?? "/");
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_RE.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/password/forgot", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(data.message || "Unable to send reset email right now.");
        return;
      }
      setInfoMessage(
        data.message || "If an eligible account exists, a password reset link has been sent."
      );
    } catch {
      setError("Network error requesting reset link.");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    if (newPassword.length < 10) {
      setError("Password must be at least 10 characters with letters and a number or symbol.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/password/reset", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetToken, new_password: newPassword }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        setError(data.message || "Reset link is invalid or expired.");
        return;
      }
      setInfoMessage(data.message || "Password reset complete. Please sign in.");
      setResetToken("");
      setNewPassword("");
      setConfirmPassword("");
      setAuthView("PASSWORD");
    } catch {
      setError("Network error resetting password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-5">
      <div className="text-center space-y-1">
        <StatusBadge variant={authDisabled ? "amber" : "brand"}>
          {authDisabled
            ? "Verification Unavailable"
            : authView === "PASSWORD"
            ? "Password Sign-In · Secure Session"
            : authView === "FORGOT" || authView === "RESET"
            ? "Account Recovery"
            : channel === "EMAIL"
            ? "Email Verification · Secure Session"
            : "Mobile OTP · Secure Session"}
        </StatusBadge>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          {authView === "PASSWORD"
            ? "Sign In with Password"
            : authView === "FORGOT"
            ? "Reset Your Password"
            : authView === "RESET"
            ? "Set a New Password"
            : channel === "EMAIL"
            ? "Verify Email Address"
            : "Verify Mobile Number"}
        </h1>
        <p className="text-xs text-[var(--mid)]">
          {authView === "OTP"
            ? `${otpLength}-digit one-time code · Short-lived session · Zero passwords required`
            : "Protected with scrypt hashing, rate limiting, and session revocation"}
        </p>
      </div>

      {passwordEnabled && (authView === "OTP" || authView === "PASSWORD") && (
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
          <button
            type="button"
            onClick={() => {
              setAuthView("OTP");
              setError(null);
              setInfoMessage(null);
            }}
            className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              authView === "OTP" ? "bg-[var(--brand-solid)] text-white" : "text-[var(--dark3)]"
            }`}
          >
            One-Time Code
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthView("PASSWORD");
              setError(null);
              setInfoMessage(null);
            }}
            className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              authView === "PASSWORD" ? "bg-[var(--brand-solid)] text-white" : "text-[var(--dark3)]"
            }`}
          >
            Password
          </button>
        </div>
      )}

      {/* Stepper */}
      {authView === "OTP" && (
      <div className="flex items-center justify-center gap-3 text-xs font-semibold">
        {stepperSteps.map((n) => (
          <div
            key={n}
            className={`flex items-center gap-1.5 ${
              step === n
                ? "text-[var(--brand)]"
                : step > n
                ? "text-[var(--green)]"
                : "text-[var(--muted)]"
            }`}
          >
            <span
              className={`w-6 h-6 rounded-full flex items-center justify-center border text-[11px] font-bold ${
                step === n
                  ? "bg-[var(--brand-solid)] text-white border-[var(--brand-solid)]"
                  : step > n
                  ? "bg-[var(--green-light)] text-[var(--green)] border-[var(--green)]/30"
                  : "bg-[var(--white)] border-[var(--border)]"
              }`}
            >
              {step > n ? <CheckCircle2 className="w-3.5 h-3.5" /> : n}
            </span>
            <span>{n === 1 ? (channel === "EMAIL" ? "Email" : "Mobile") : n === 2 ? "Verify Code" : "Guardian"}</span>
          </div>
        ))}
      </div>
      )}

      <div className="gk-card p-6 space-y-4">
        {infoMessage && (
          <div role="status" className="rounded-lg bg-[var(--green-light)] border border-[var(--green)]/25 px-3 py-2 text-xs text-[var(--green)] font-medium">
            {infoMessage}
          </div>
        )}
        {authDisabled && (
          <div className="rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 text-xs text-[var(--dark3)] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
            <span>
              {caps?.auth_unavailable_reason ||
                "Sign-in and registration are temporarily unavailable. You can still browse tutors anonymously."}
            </span>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/20 px-3 py-2 text-xs text-[var(--red)] font-medium">
            {error}
          </div>
        )}

        {authView === "PASSWORD" && (
          <form onSubmit={handlePasswordLogin} noValidate className="space-y-4">
            <div>
              <label htmlFor="auth-pwd-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Email Address</label>
              <input
                id="auth-pwd-email"
                type="email"
                autoComplete="email"
                className="gk-input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="auth-pwd-input" className="text-xs font-semibold text-[var(--dark3)]">Password</label>
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mid)] hover:text-[var(--brand)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id="auth-pwd-input"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                className="gk-input"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <button type="submit" disabled={loading} className="gk-btn-primary w-full py-2.5 disabled:opacity-50">
              {loading ? "Signing in…" : "Sign In"}
            </button>
            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setAuthView("FORGOT");
                  setError(null);
                  setInfoMessage(null);
                }}
                className="text-xs font-semibold text-[var(--brand)] cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
          </form>
        )}

        {authView === "FORGOT" && (
          <form onSubmit={handleForgotPassword} noValidate className="space-y-4">
            <p className="text-xs text-[var(--mid)]">
              Enter your registered email address and we will send a 30-minute one-time reset link if email recovery is enabled.
            </p>
            <div>
              <label htmlFor="auth-forgot-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Email Address</label>
              <input
                id="auth-forgot-email"
                type="email"
                autoComplete="email"
                className="gk-input"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <button type="submit" disabled={loading} className="gk-btn-primary w-full py-2.5 disabled:opacity-50">
              {loading ? "Sending…" : "Send Reset Link"}
            </button>
            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setAuthView("PASSWORD");
                  setError(null);
                }}
                className="text-xs font-semibold text-[var(--brand)] cursor-pointer"
              >
                Back to Password Sign-In
              </button>
            </div>
          </form>
        )}

        {authView === "RESET" && (
          <form onSubmit={handleResetPassword} noValidate className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="auth-new-pwd" className="text-xs font-semibold text-[var(--dark3)]">New Password</label>
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--mid)] hover:text-[var(--brand)] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                id="auth-new-pwd"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className="gk-input"
                placeholder="Min 10 chars, letters + number/symbol"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="auth-confirm-pwd" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Confirm New Password</label>
              <input
                id="auth-confirm-pwd"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                className="gk-input"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <button type="submit" disabled={loading} className="gk-btn-primary w-full py-2.5 disabled:opacity-50">
              {loading ? "Saving…" : "Reset Password"}
            </button>
            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setAuthView("PASSWORD");
                  setError(null);
                }}
                className="text-xs font-semibold text-[var(--brand)] cursor-pointer"
              >
                Back to Password Sign-In
              </button>
            </div>
          </form>
        )}

        {authView === "OTP" && step === 1 && (
          <form onSubmit={handleSendOtp} noValidate className="space-y-4">
            {showChannelToggle && (
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                <button
                  type="button"
                  onClick={() => setChannel("EMAIL")}
                  className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    channel === "EMAIL" ? "bg-[var(--brand-solid)] text-white" : "text-[var(--dark3)]"
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" /> Email
                </button>
                <button
                  type="button"
                  onClick={() => setChannel("SMS")}
                  className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    channel === "SMS" ? "bg-[var(--brand-solid)] text-white" : "text-[var(--dark3)]"
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" /> Mobile SMS
                </button>
              </div>
            )}

            <div>
              <span id="auth-purpose-label" className="gk-label">
                What would you like to do?
              </span>
              <div
                id="auth-purpose"
                role="radiogroup"
                aria-labelledby="auth-purpose-label"
                className="grid gap-2"
              >
                {[
                  {
                    value: "LOGIN" as OtpPurpose,
                    title: "Sign in to existing account",
                    desc: "Students, tutors, agencies, and staff",
                    show: true,
                  },
                  {
                    value: "LEAD_SUBMIT" as OtpPurpose,
                    title: "Student / Parent — Find a tutor",
                    desc: "Post a verified tuition requirement",
                    show: studentRegEnabled,
                  },
                  {
                    value: "REGISTRATION" as OtpPurpose,
                    title: "Tutor — Join GuruKhojo",
                    desc: "Create your teaching profile for review",
                    show: tutorRegEnabled,
                  },
                ]
                  .filter((o) => o.show)
                  .map((opt) => {
                    const selected = purpose === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => {
                          setPurpose(opt.value);
                          setError(null);
                        }}
                        className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                          selected
                            ? "bg-[var(--brand-pale)] border-[var(--brand)] ring-1 ring-[var(--brand)]/25"
                            : "bg-[var(--white)] border-[var(--border)] hover:border-[var(--brand)]/60"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-semibold ${selected ? "text-[var(--brand)]" : "text-[var(--dark)]"}`}>
                            {opt.title}
                          </span>
                          <span
                            className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                              selected ? "border-[var(--brand)]" : "border-[var(--border)]"
                            }`}
                          >
                            {selected && <span className="w-2 h-2 rounded-full bg-[var(--brand)]" />}
                          </span>
                        </div>
                        <div className="text-xs text-[var(--mid)] mt-0.5">{opt.desc}</div>
                      </button>
                    );
                  })}
              </div>
            </div>

            {channel === "EMAIL" ? (
              <div>
                <label htmlFor="auth-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  className="gk-input"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            ) : (
              <div>
                <label htmlFor="auth-mobile" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Mobile Number (+91)
                </label>
                <div className="flex gap-2">
                  <span className="inline-flex items-center px-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--dark3)]">
                    +91
                  </span>
                  <input
                    id="auth-mobile"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    className="gk-input font-mono"
                    placeholder="9XXXXXXXXX"
                    maxLength={10}
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
              </div>
            )}

            {requiresBothChannels && (
              channel === "EMAIL" ? (
                <div>
                  <label htmlFor="auth-mobile-secondary" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Mobile Number (+91, Required for Dual Verification)
                  </label>
                  <input
                    id="auth-mobile-secondary"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    className="gk-input font-mono"
                    placeholder="9XXXXXXXXX"
                    maxLength={10}
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="auth-email-secondary" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Email Address (Required for Dual Verification)
                  </label>
                  <input
                    id="auth-email-secondary"
                    type="email"
                    autoComplete="email"
                    className="gk-input"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              )
            )}

            {isRegistrationOrLead ? (
              <>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="auth-full-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                      Full Name (Optional)
                    </label>
                    <input
                      id="auth-full-name"
                      autoComplete="name"
                      className="gk-input"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Aarav Mehta"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-age" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                      Declared Age
                    </label>
                    <input
                      id="auth-age"
                      className="gk-input"
                      type="number"
                      min={5}
                      max={99}
                      value={declaredAge}
                      onChange={(e) => setDeclaredAge(e.target.value)}
                    />
                  </div>
                </div>

                {needsGuardianStep && (
                  <div className="rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 text-xs text-[var(--dark3)]">
                    <strong className="text-[var(--amber)]">Minor detected (&lt; 18):</strong>{" "}
                    Step 3 will require parent/guardian consent verification.
                  </div>
                )}

                <label className="flex items-start gap-2.5 text-xs text-[var(--dark3)] bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5 accent-[var(--brand)]"
                  />
                  <span>
                    I accept the{" "}
                    <Link href="/privacy" className="text-[var(--brand)] underline font-semibold">
                      Privacy Policy
                    </Link>{" "}
                    and{" "}
                    <Link href="/terms" className="text-[var(--brand)] underline font-semibold">
                      Terms of Use
                    </Link>
                    , and consent to processing my {channel === "EMAIL" ? "email address" : "mobile number"} for verification.
                  </span>
                </label>
              </>
            ) : (
              <p className="text-xs text-[var(--mid)] text-center">
                By signing in, you agree to our{" "}
                <Link href="/privacy" className="text-[var(--brand)] underline font-semibold">
                  Privacy Policy
                </Link>{" "}
                and{" "}
                <Link href="/terms" className="text-[var(--brand)] underline font-semibold">
                  Terms of Use
                </Link>
                .
              </p>
            )}

            <button
              type="submit"
              disabled={loading || otpAuthDisabled}
              className="gk-btn-primary w-full py-2.5 disabled:opacity-50"
            >
              {channel === "EMAIL" ? <Mail className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
              {loading ? "Sending…" : `Send ${otpLength}-Digit Code`}
            </button>
          </form>
        )}

        {authView === "OTP" && step === 2 && (
          <form onSubmit={handleVerify} className="space-y-4">
            <div className="rounded-lg bg-[var(--blue-light)]/80 p-3 text-xs text-[var(--blue)] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                Code sent to <strong>{channel === "EMAIL" ? email : `+91 ${mobile}`}</strong>. Expires in{" "}
                <strong className="font-mono">{mm}:{ss}</strong>. Attempts remaining:{" "}
                <strong>{attemptsLeft}</strong>.
                {isPreview && <> Preview code: <strong>{"12345678".slice(0, otpLength)}</strong>.</>}
              </div>
            </div>
            <div>
              <label htmlFor="auth-otp-code" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Enter {otpLength}-Digit Code ({channel === "EMAIL" ? "Email" : "SMS"})
              </label>
              <input
                id="auth-otp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="gk-input text-center text-xl font-mono tracking-[0.45em]"
                maxLength={otpLength}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                placeholder={"0".repeat(otpLength)}
              />
            </div>
            {requiresBothChannels && (
              <div>
                <label htmlFor="auth-otp-secondary" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Enter {otpLength}-Digit Code ({channel === "EMAIL" ? "Mobile SMS" : "Email"})
                </label>
                <input
                  id="auth-otp-secondary"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="gk-input text-center text-xl font-mono tracking-[0.45em]"
                  maxLength={otpLength}
                  value={secondaryOtp}
                  onChange={(e) => setSecondaryOtp(e.target.value.replace(/\D/g, ""))}
                  placeholder={"0".repeat(otpLength)}
                />
              </div>
            )}
            <div className="flex items-center justify-between text-xs text-[var(--mid)]">
              <button
                type="button"
                disabled={resendCooldown > 0 || loading}
                onClick={handleSendOtp}
                className="font-semibold text-[var(--brand)] disabled:text-[var(--muted)] cursor-pointer"
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend code"}
              </button>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(1)} className="gk-btn-outline flex-1">
                Back
              </button>
              <button type="submit" disabled={loading} className="gk-btn-primary flex-1">
                {isMinor && purpose === "LEAD_SUBMIT"
                  ? "Next: Guardian Consent"
                  : loading
                  ? "Verifying…"
                  : "Verify & Continue"}
              </button>
            </div>
          </form>
        )}

        {authView === "OTP" && step === 3 && (
          <form onSubmit={handleVerify} noValidate className="space-y-4">
            <div className="rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 text-xs text-[var(--dark3)] flex items-start gap-2">
              <Lock className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
              <div>
                <strong>Parent / Guardian Verification:</strong> For students under 18, a separate guardian {channel === "EMAIL" ? "email address" : "mobile number"} must verify consent. It is stored only as a keyed cryptographic hash.
              </div>
            </div>
            <div>
              <label htmlFor="auth-guardian-contact" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Parent / Guardian {channel === "EMAIL" ? "Email" : "Mobile"}
              </label>
              <div className="flex gap-2">
                {channel === "EMAIL" ? (
                  <input
                    id="auth-guardian-contact"
                    type="email"
                    autoComplete="off"
                    className="gk-input flex-1"
                    value={guardianEmail}
                    onChange={(e) => setGuardianEmail(e.target.value)}
                    placeholder="parent@example.com"
                  />
                ) : (
                  <input
                    id="auth-guardian-contact"
                    inputMode="numeric"
                    autoComplete="off"
                    className="gk-input font-mono flex-1"
                    maxLength={10}
                    value={guardianMobile}
                    onChange={(e) => setGuardianMobile(e.target.value.replace(/\D/g, ""))}
                    placeholder="9XXXXXXXXX"
                  />
                )}
                <button
                  type="button"
                  disabled={loading || resendCooldown > 0}
                  onClick={handleSendGuardianOtp}
                  className="gk-btn-outline text-xs shrink-0 disabled:opacity-50"
                >
                  {resendCooldown > 0 ? `Wait ${resendCooldown}s` : "Send Code"}
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="auth-guardian-otp" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Guardian {otpLength}-Digit Code
                {isPreview ? ` (preview: ${"12345678".slice(0, otpLength)})` : ""}
              </label>
              <input
                id="auth-guardian-otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="gk-input text-center font-mono tracking-[0.4em]"
                maxLength={otpLength}
                value={guardianOtp}
                onChange={(e) => setGuardianOtp(e.target.value.replace(/\D/g, ""))}
                placeholder={"0".repeat(otpLength)}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-[var(--mid)]">
              <button
                type="button"
                disabled={resendCooldown > 0 || loading}
                onClick={handleSendGuardianOtp}
                className="font-semibold text-[var(--brand)] disabled:text-[var(--muted)] cursor-pointer"
              >
                {resendCooldown > 0 ? `Resend guardian code in ${resendCooldown}s` : "Resend guardian code"}
              </button>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(2)} className="gk-btn-outline flex-1">
                Back
              </button>
              <button type="submit" disabled={loading} className="gk-btn-primary flex-1">
                {loading ? "Verifying…" : "Verify Guardian & Sign In"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function parseSafeNext(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("next");
  if (!raw || /[\x00-\x1f\x7f\\]/.test(raw) || !raw.startsWith("/") || raw.startsWith("//")) {
    return null;
  }
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    if (parsed.pathname === "/auth" || parsed.pathname === "/auth/") return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

export default function AuthPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-lg mx-auto py-12 text-center text-sm text-[var(--mid)]">
          Loading sign-in…
        </div>
      }
    >
      <AuthPageContent />
    </Suspense>
  );
}
