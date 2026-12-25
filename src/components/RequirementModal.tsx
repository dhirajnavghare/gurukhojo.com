"use client";

import React, { useEffect, useState } from "react";
import { X, ShieldCheck, CheckCircle2 } from "lucide-react";
import { fetchSearchData, submitStudentRequirement, requestOtp, verifyOtp } from "@/lib/api";
import { useRole } from "@/lib/role-context";
import type { AreaPublic, SubjectHierarchyFull, TeachingMode } from "@/lib/types";

interface SubjectOption {
  subject_id: string;
  level_id: string;
  label: string;
}

function flattenSubjectOptions(categories: SubjectHierarchyFull[]): SubjectOption[] {
  const opts: SubjectOption[] = [];
  for (const cat of categories) {
    for (const board of cat.boards) {
      for (const lvl of board.levels) {
        for (const sub of lvl.subjects) {
          opts.push({
            subject_id: sub.id,
            level_id: lvl.id,
            label: `${sub.name} · ${lvl.name} (${board.name})`,
          });
        }
      }
    }
  }
  return opts;
}

export function RequirementModal({
  open,
  onClose,
  preselectedTutorName,
  defaultSubjectId = "",
  defaultLevelId = "",
}: {
  open: boolean;
  onClose: () => void;
  preselectedTutorName?: string;
  defaultSubjectId?: string;
  defaultLevelId?: string;
}) {
  const isPreview = process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true";
  const { setStudentSessionMode, showToast } = useRole();
  const [step, setStep] = useState<"FORM" | "OTP" | "DONE">("FORM");
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [subjectOptions, setSubjectOptions] = useState<SubjectOption[]>([]);
  const [selectedSubjectKey, setSelectedSubjectKey] = useState(
    defaultSubjectId && defaultLevelId ? `${defaultSubjectId}|${defaultLevelId}` : ""
  );
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [age, setAge] = useState("19");
  const [areaId, setAreaId] = useState("");
  const [mode, setMode] = useState<TeachingMode>("BOTH");
  const [timing, setTiming] = useState("Mon–Fri · 6:00 PM – 7:30 PM");
  const [budgetMin, setBudgetMin] = useState("4000");
  const [budgetMax, setBudgetMax] = useState("7000");
  const [consent, setConsent] = useState(false);
  const [otp, setOtp] = useState("");
  const [guardianMobile, setGuardianMobile] = useState("");
  const [guardianOtp, setGuardianOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [createdLeadId, setCreatedLeadId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep("FORM");
      setError(null);
      setOtp("");
      setGuardianOtp("");
      setCreatedLeadId(null);
      const initialKey =
        defaultSubjectId && defaultLevelId ? `${defaultSubjectId}|${defaultLevelId}` : "";
      setSelectedSubjectKey(initialKey);
      fetchSearchData()
        .then(({ data }) => {
          setAreas(data.areas);
          if (data.areas.length > 0) {
            setAreaId((curr) => curr || data.areas[0].id);
          }
          const opts = flattenSubjectOptions(data.categories);
          setSubjectOptions(opts);
          if (!initialKey && opts.length > 0) {
            setSelectedSubjectKey(`${opts[0].subject_id}|${opts[0].level_id}`);
          }
        })
        .catch(() => {});
    }
  }, [open, defaultSubjectId, defaultLevelId]);

  if (!open) return null;

  const isMinor = Number(age) < 18;
  const [activeSubjectId, activeLevelId] = selectedSubjectKey
    ? selectedSubjectKey.split("|")
    : [defaultSubjectId, defaultLevelId];

  const handleProceed = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!activeSubjectId || !activeLevelId) {
      setError("Select a subject and level before continuing.");
      return;
    }
    if (!areaId) {
      setError("Select an active locality before continuing.");
      return;
    }
    if (!name.trim() || !/^[6-9]\d{9}$/.test(mobile.trim())) {
      setError("Enter your name and a valid 10-digit Indian mobile number.");
      return;
    }
    if (!consent) {
      setError("DPDP Act 2023 consent is required before submitting.");
      return;
    }
    if (isMinor && !/^[6-9]\d{9}$/.test(guardianMobile.trim())) {
      setError(
        "Because declared age is under 18, a separate parent/guardian mobile number is required for verification."
      );
      return;
    }

    setLoading(true);
    try {
      await requestOtp(mobile.trim(), "LEAD_SUBMIT");
      if (isMinor) {
        await requestOtp(guardianMobile.trim(), "PARENTAL_CONSENT");
      }
      setStep("OTP");
      showToast(
        isPreview
          ? isMinor
            ? "Student & Guardian OTPs sent (preview: 123456)"
            : "OTP sent (preview code: 123456)"
          : isMinor
          ? "Verification codes sent to student and guardian mobiles."
          : "Verification code sent to your mobile."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to request OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAndSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await verifyOtp({
        mobile: mobile.trim(),
        otp_code: otp.trim(),
        purpose: "LEAD_SUBMIT",
        consent_accepted: true,
        declared_age: Number(age),
        guardian_mobile: isMinor ? guardianMobile.trim() : undefined,
        guardian_otp_code: isMinor ? guardianOtp.trim() : undefined,
      });
      const res = await submitStudentRequirement({
        subject_id: activeSubjectId,
        level_id: activeLevelId,
        area_id: areaId,
        teaching_mode: mode,
        preferred_timing: timing,
        budget_min: Number(budgetMin),
        budget_max: Number(budgetMax),
        contact_name: name.trim(),
        contact_mobile: mobile.trim(),
        consent_accepted: true,
        declared_age: Number(age),
      });
      setStudentSessionMode("OTP_TEMP");
      setCreatedLeadId(res.lead_id);
      setStep("DONE");
      showToast("Requirement submitted — matching local tutors now.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="req-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="gk-card w-full max-w-lg max-h-[92vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 id="req-modal-title" className="text-base font-bold text-[var(--dark)]">
              {preselectedTutorName
                ? `Request ${preselectedTutorName}`
                : "Post Your Tuition Requirement"}
            </h2>
            <p className="text-xs text-[var(--mid)]">
              OTP-verified submission · Contact stays hidden until tutor accepts
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg hover:bg-[var(--surface2)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          {error && (
            <div className="mb-4 rounded-lg bg-[var(--red-light)] border border-[var(--red)]/20 px-3 py-2 text-xs text-[var(--red)] font-medium">
              {error}
            </div>
          )}

          {step === "FORM" && (
            <form onSubmit={handleProceed} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Subject &amp; Level
                </label>
                <select
                  className="gk-input"
                  value={selectedSubjectKey}
                  onChange={(e) => setSelectedSubjectKey(e.target.value)}
                >
                  {subjectOptions.length === 0 ? (
                    <option value="">No active subjects available</option>
                  ) : (
                    subjectOptions.map((opt) => (
                      <option
                        key={`${opt.subject_id}|${opt.level_id}`}
                        value={`${opt.subject_id}|${opt.level_id}`}
                      >
                        {opt.label}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Student / Parent Name
                  </label>
                  <input
                    className="gk-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Mehta"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Mobile Number (India)
                  </label>
                  <input
                    className="gk-input"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="9XXXXXXXXX"
                    maxLength={10}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Declared Age
                  </label>
                  <input
                    className="gk-input"
                    type="number"
                    min={5}
                    max={99}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Area (Name only — coords hidden)
                  </label>
                  <select
                    className="gk-input"
                    value={areaId}
                    onChange={(e) => setAreaId(e.target.value)}
                  >
                    {areas.length === 0 ? (
                      <option value="">No active areas available</option>
                    ) : (
                      areas.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}, {a.city_name} ({a.pincode})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {isMinor && (
                <div className="rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 space-y-1.5">
                  <div className="text-xs font-bold text-[var(--amber)]">
                    Parent / Guardian Consent Required
                  </div>
                  <p className="text-[11px] text-[var(--dark3)]">
                    For students under 18, a guardian mobile must verify consent via OTP.
                  </p>
                  <input
                    className="gk-input bg-white"
                    value={guardianMobile}
                    onChange={(e) => setGuardianMobile(e.target.value)}
                    placeholder="Guardian 10-digit mobile"
                    maxLength={10}
                  />
                </div>
              )}

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Mode
                  </label>
                  <select
                    className="gk-input"
                    value={mode}
                    onChange={(e) => setMode(e.target.value as TeachingMode)}
                  >
                    <option value="BOTH">Both</option>
                    <option value="OFFLINE">Offline</option>
                    <option value="ONLINE">Online</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Budget Min (₹)
                  </label>
                  <input
                    className="gk-input"
                    type="number"
                    value={budgetMin}
                    onChange={(e) => setBudgetMin(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Budget Max (₹)
                  </label>
                  <input
                    className="gk-input"
                    type="number"
                    value={budgetMax}
                    onChange={(e) => setBudgetMax(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Preferred Timing
                </label>
                <input
                  className="gk-input"
                  value={timing}
                  onChange={(e) => setTiming(e.target.value)}
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[var(--dark3)] bg-[var(--surface)] border border-[var(--border)] rounded-lg p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  className="mt-0.5 accent-[var(--brand)]"
                />
                <span>
                  I agree to the{" "}
                  <a href="/privacy" className="text-[var(--brand)] underline font-semibold">
                    Privacy Notice
                  </a>{" "}
                  and consent to processing this requirement under the DPDP Act 2023. My mobile is shared only with the tutor who accepts this lead.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={onClose} className="gk-btn-outline">
                  Cancel
                </button>
                <button type="submit" disabled={loading} className="gk-btn-primary">
                  {loading ? "Sending OTP…" : "Send OTP & Continue"}
                </button>
              </div>
            </form>
          )}

          {step === "OTP" && (
            <form onSubmit={handleVerifyAndSubmit} className="space-y-4">
              <div className="rounded-lg bg-[var(--blue-light)] p-3 text-xs text-[var(--blue)] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  Enter the 6-digit code sent to <strong>+91 {mobile}</strong>. Valid for 5 minutes (max 3 attempts).
                  {isPreview && (
                    <> Preview code: <strong>123456</strong>.</>
                  )}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  6-Digit Verification Code
                </label>
                <input
                  className="gk-input text-center text-lg font-mono tracking-[0.4em]"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="000000"
                />
              </div>
              {isMinor && (
                <div>
                  <label className="text-xs font-semibold text-[var(--amber)] block mb-1">
                    Guardian 6-Digit Verification Code
                  </label>
                  <input
                    className="gk-input text-center text-lg font-mono tracking-[0.4em]"
                    maxLength={6}
                    value={guardianOtp}
                    onChange={(e) => setGuardianOtp(e.target.value)}
                    placeholder="000000"
                  />
                </div>
              )}
              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setStep("FORM")}
                  className="gk-btn-outline"
                >
                  Back
                </button>
                <button type="submit" disabled={loading} className="gk-btn-primary">
                  {loading ? "Verifying…" : "Verify & Post Requirement"}
                </button>
              </div>
            </form>
          )}

          {step === "DONE" && (
            <div className="text-center py-4 space-y-3">
              <div className="w-12 h-12 mx-auto rounded-full bg-[var(--green-light)] text-[var(--green)] flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-[var(--dark)]">
                Requirement Submitted!
              </h3>
              <p className="text-xs text-[var(--mid)] max-w-sm mx-auto leading-relaxed">
                Request <strong>{createdLeadId}</strong> has been received and matched with eligible local tutors. The first matched tutor receives an exclusive 30-minute response window — your phone number stays hidden until they accept.
              </p>
              <div className="pt-2 flex justify-center gap-2">
                <button type="button" onClick={onClose} className="gk-btn-primary">
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
