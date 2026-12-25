"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { requestOtp, verifyOtp } from "@/lib/api";
import { ROLE_META, useRole } from "@/lib/role-context";
import type { OtpPurpose, UserRole } from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";

export default function AuthPage() {
  const router = useRouter();
  const { setRole, setStudentSessionMode, showToast } = useRole();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [purpose, setPurpose] = useState<OtpPurpose>("LEAD_SUBMIT");
  const [mobile, setMobile] = useState("");
  const [fullName, setFullName] = useState("");
  const [declaredAge, setDeclaredAge] = useState("20");
  const [consent, setConsent] = useState(false);
  const [otp, setOtp] = useState("");
  const [guardianMobile, setGuardianMobile] = useState("");
  const [guardianOtp, setGuardianOtp] = useState("");
  const [attemptsLeft, setAttemptsLeft] = useState(3);
  const [countdown, setCountdown] = useState(300);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const isMinor = Number(declaredAge) < 18;

  useEffect(() => {
    if (step !== 2 || countdown <= 0) return;
    const t = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [step, countdown]);

  const mm = String(Math.floor(countdown / 60)).padStart(2, "0");
  const ss = String(countdown % 60).padStart(2, "0");

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^[6-9]\d{9}$/.test(mobile.trim())) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    if ((purpose === "LEAD_SUBMIT" || purpose === "REGISTRATION") && !consent) {
      setError("Explicit DPDP Act 2023 consent is required (§19.1).");
      return;
    }
    setLoading(true);
    try {
      await requestOtp(mobile.trim(), purpose);
      setCountdown(300);
      setAttemptsLeft(3);
      setStep(2);
      showToast(
        process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true"
          ? "OTP requested (preview mode code: 123456)."
          : "Verification code sent. Please check your phone or email."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (attemptsLeft <= 0) {
      setError("OTP_MAX_ATTEMPTS_REACHED — request a new OTP.");
      return;
    }
    if (isMinor && !guardianOtp.trim() && (purpose === "LEAD_SUBMIT" || purpose === "REGISTRATION")) {
      setStep(3);
      return;
    }
    setLoading(true);
    try {
      const res = await verifyOtp({
        mobile: mobile.trim(),
        otp_code: otp.trim(),
        purpose,
        consent_accepted: consent,
        declared_age: Number(declaredAge),
        guardian_mobile: isMinor ? guardianMobile.trim() : undefined,
        guardian_otp_code: isMinor ? guardianOtp.trim() : undefined,
        full_name: fullName.trim() || undefined,
      });
      // Session token is stored in HttpOnly SameSite=Lax cookie by the API (no localStorage XSS risk)
      const mappedRole = (res.role as UserRole) || "STUDENT";
      setRole(mappedRole);
      if (mappedRole === "STUDENT") {
        setStudentSessionMode("OTP_TEMP");
      }
      showToast(`Signed in as ${ROLE_META[mappedRole]?.label ?? mappedRole}`);
      const nextParam =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("next")
          : null;
      const safeNext =
        nextParam &&
        nextParam.startsWith("/") &&
        !nextParam.startsWith("//") &&
        !nextParam.includes("\\")
          ? nextParam
          : null;
      router.push(safeNext ?? ROLE_META[mappedRole]?.homePath ?? "/");
    } catch (err) {
      setAttemptsLeft((a) => Math.max(0, a - 1));
      setError(err instanceof Error ? err.message : "Invalid OTP");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto space-y-5">
      <div className="text-center space-y-1">
        <StatusBadge variant="brand">OTP-First Auth · HS256 JWT</StatusBadge>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Verify Mobile Number
        </h1>
        <p className="text-xs text-[var(--mid)]">
          OTP hashed as SHA-256(otp || salt) · 5-min TTL · 5 requests/hour · Max 3 attempts
        </p>
      </div>

      {/* Stepper */}
      <div className="flex items-center justify-center gap-3 text-xs font-semibold">
        {[1, 2, 3].map((n) => (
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
                  ? "bg-[var(--brand)] text-white border-[var(--brand)]"
                  : step > n
                  ? "bg-[var(--green-light)] text-[var(--green)] border-[var(--green)]/30"
                  : "bg-white border-[var(--border)]"
              }`}
            >
              {step > n ? <CheckCircle2 className="w-3.5 h-3.5" /> : n}
            </span>
            <span>{n === 1 ? "Mobile" : n === 2 ? "Verify OTP" : "Guardian"}</span>
          </div>
        ))}
      </div>

      <div className="gk-card p-6 space-y-4">
        {error && (
          <div className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/20 px-3 py-2 text-xs text-[var(--red)] font-medium">
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleSendOtp} className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Purpose
              </label>
              <select
                className="gk-input"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as OtpPurpose)}
              >
                <option value="LEAD_SUBMIT">Student — Submit Requirement (24h session)</option>
                <option value="REGISTRATION">Tutor — Self-Registration</option>
                <option value="LOGIN">Existing Account — Login</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Mobile Number (+91)
              </label>
              <div className="flex gap-2">
                <span className="inline-flex items-center px-3 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--dark3)]">
                  +91
                </span>
                <input
                  className="gk-input font-mono"
                  placeholder="9XXXXXXXXX"
                  maxLength={10}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Full Name (Optional)
                </label>
                <input
                  className="gk-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Aarav Mehta"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Declared Age
                </label>
                <input
                  className="gk-input"
                  type="number"
                  min={5}
                  max={99}
                  value={declaredAge}
                  onChange={(e) => setDeclaredAge(e.target.value)}
                />
              </div>
            </div>

            {isMinor && (
              <div className="rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 text-xs text-[var(--dark3)]">
                <strong className="text-[var(--amber)]">Minor detected (&lt; 18):</strong>{" "}
                Step 3 will require parent/guardian OTP consent (DPDP Act §19.3).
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
                , and consent to processing my mobile number for OTP verification.
              </span>
            </label>

            <button type="submit" disabled={loading} className="gk-btn-primary w-full py-2.5">
              <Smartphone className="w-4 h-4" />
              {loading ? "Sending…" : "Send 6-Digit OTP"}
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleVerify} className="space-y-4">
            <div className="rounded-lg bg-[var(--blue-light)]/80 p-3 text-xs text-[var(--blue)] flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                OTP sent to <strong>+91 {mobile}</strong>. Expires in{" "}
                <strong className="font-mono">{mm}:{ss}</strong>. Attempts remaining:{" "}
                <strong>{attemptsLeft}</strong>.
                {process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true" && (
                  <> Preview code: <strong>123456</strong>.</>
                )}
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Enter OTP Code
              </label>
              <input
                className="gk-input text-center text-xl font-mono tracking-[0.45em]"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="gk-btn-outline flex-1"
              >
                Back
              </button>
              <button type="submit" disabled={loading} className="gk-btn-primary flex-1">
                {isMinor ? "Next: Guardian OTP" : loading ? "Verifying…" : "Verify & Continue"}
              </button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleVerify} className="space-y-4">
            <div className="rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 text-xs text-[var(--dark3)] flex items-start gap-2">
              <Lock className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
              <div>
                <strong>Parent / Guardian Verification:</strong> For students under 18, a separate guardian mobile must verify consent. Guardian mobile numbers are stored only as keyed cryptographic hashes.
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Parent / Guardian Mobile
              </label>
              <input
                className="gk-input font-mono"
                maxLength={10}
                value={guardianMobile}
                onChange={(e) => setGuardianMobile(e.target.value.replace(/\D/g, ""))}
                placeholder="9822001122"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Guardian 6-Digit OTP
                {process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true" ? " (preview: 123456)" : ""}
              </label>
              <input
                className="gk-input text-center font-mono tracking-[0.4em]"
                maxLength={6}
                value={guardianOtp}
                onChange={(e) => setGuardianOtp(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
              />
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(2)} className="gk-btn-outline flex-1">
                Back
              </button>
              <button type="submit" disabled={loading} className="gk-btn-primary flex-1">
                Verify Guardian &amp; Sign In
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
