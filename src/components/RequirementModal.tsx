"use client";

import React, { useEffect, useMemo, useState } from "react";
import { X, ShieldCheck, CheckCircle2, AlertCircle, Mail, Smartphone } from "lucide-react";
import {
  fetchCapabilities,
  fetchSearchData,
  submitStudentRequirement,
  requestOtp,
  verifyOtp,
  type PublicCapabilities,
} from "@/lib/api";
import { useRole } from "@/lib/role-context";
import { isPreviewModeEnabled } from "@/lib/env";
import { AutocompleteSelect, type AutocompleteOption } from "@/components/AutocompleteSelect";
import type { AreaPublic, SubjectHierarchyFull, TeachingMode } from "@/lib/types";

const MODE_OPTIONS: AutocompleteOption[] = [
  { value: "BOTH", label: "Home & Online" },
  { value: "OFFLINE", label: "At Home / In-Person" },
  { value: "ONLINE", label: "Online" },
];

const FREQUENCY_OPTIONS: AutocompleteOption[] = [
  { value: "2 classes / week", label: "2 classes / week" },
  { value: "3 classes / week", label: "3 classes / week" },
  { value: "5 classes / week", label: "5 classes / week" },
  { value: "Daily (Mon–Sat)", label: "Daily (Mon–Sat)" },
  { value: "Weekends only", label: "Weekends only" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  defaultCityId = "",
  defaultAreaId = "",
  defaultMode,
}: {
  open: boolean;
  onClose: () => void;
  preselectedTutorName?: string;
  defaultSubjectId?: string;
  defaultLevelId?: string;
  defaultCityId?: string;
  defaultAreaId?: string;
  defaultMode?: TeachingMode | "";
}) {
  const isPreview = isPreviewModeEnabled();
  const { role, refreshSession, setStudentSessionMode, showToast } = useRole();
  const [caps, setCaps] = useState<PublicCapabilities | null>(null);
  const [channel, setChannel] = useState<"EMAIL" | "SMS">("SMS");
  const [step, setStep] = useState<"FORM" | "OTP" | "DONE">("FORM");
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [subjectOptions, setSubjectOptions] = useState<SubjectOption[]>([]);
  const [selectedSubjectKey, setSelectedSubjectKey] = useState(
    defaultSubjectId && defaultLevelId ? `${defaultSubjectId}|${defaultLevelId}` : ""
  );
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const [email, setEmail] = useState("");
  const [age, setAge] = useState("19");
  const [cityId, setCityId] = useState(defaultCityId);
  const [areaId, setAreaId] = useState(defaultAreaId);
  const [mode, setMode] = useState<TeachingMode>(defaultMode || "BOTH");
  const [timing, setTiming] = useState("Mon–Fri · 6:00 PM – 7:30 PM");
  const [classFrequency, setClassFrequency] = useState("5 classes / week");
  const [budgetMin, setBudgetMin] = useState("4000");
  const [budgetMax, setBudgetMax] = useState("7000");
  const [consent, setConsent] = useState(false);
  const [otp, setOtp] = useState("");
  const [guardianMobile, setGuardianMobile] = useState("");
  const [guardianEmail, setGuardianEmail] = useState("");
  const [guardianOtp, setGuardianOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [flaggedForReview, setFlaggedForReview] = useState(false);
  const [createdLeadId, setCreatedLeadId] = useState<string | null>(null);

  const handleDetectArea = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("Location access is unavailable — please select your area from the list.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(
            `/api/v1/search/nearest-area?lat=${encodeURIComponent(pos.coords.latitude)}&lng=${encodeURIComponent(pos.coords.longitude)}`
          );
          const body = await res.json().catch(() => null);
          if (!res.ok || !body?.area?.id) {
            setError(body?.message || "No configured area found near your location.");
            return;
          }
          if (body.area.city_id) setCityId(String(body.area.city_id));
          setAreaId(String(body.area.id));
          showToast(`Selected nearest area: ${body.area.name}`);
        } catch {
          setError("Could not resolve nearest area.");
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        setError("Location permission denied — choose an area manually.");
      },
      { timeout: 8000 }
    );
  };

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setStep("FORM");
    setError(null);
    setName("");
    setMobile("");
    setEmail("");
    setAge("19");
    setTiming("Mon–Fri · 6:00 PM – 7:30 PM");
    setClassFrequency("5 classes / week");
    setBudgetMin("4000");
    setBudgetMax("7000");
    setConsent(false);
    setOtp("");
    setGuardianMobile("");
    setGuardianEmail("");
    setGuardianOtp("");
    setResendCooldown(0);
    setFlaggedForReview(false);
    setCreatedLeadId(null);
    const initialKey =
      defaultSubjectId && defaultLevelId ? `${defaultSubjectId}|${defaultLevelId}` : "";
    setSelectedSubjectKey(initialKey);
    setCityId(defaultCityId || "");
    setAreaId(defaultAreaId || "");
    setMode(defaultMode || "BOTH");

    fetchSearchData()
      .then(({ data }) => {
        if (!active) return;
        setAreas(data.areas);
        const preferredArea = defaultAreaId
          ? data.areas.find((a) => a.id === defaultAreaId)
          : undefined;
        if (preferredArea) {
          setCityId(preferredArea.city_id);
          setAreaId(preferredArea.id);
        } else if (defaultCityId) {
          setCityId(defaultCityId);
        }
        const opts = flattenSubjectOptions(data.categories);
        setSubjectOptions(opts);
      })
      .catch(() => {});

    fetchCapabilities()
      .then((data) => {
        if (!active || !data) return;
        setCaps(data);
        if (data.email_auth_enabled && !data.sms_auth_enabled) setChannel("EMAIL");
        else if (data.sms_auth_enabled && !data.email_auth_enabled) setChannel("SMS");
        else if (data.email_auth_enabled) setChannel("EMAIL");
      })
      .catch(() => {});

    // Pre-fill saved location & contact details when a signed-in student opens the modal
    if (role === "STUDENT") {
      fetch("/api/v1/students/profile", { credentials: "same-origin" })
        .then(async (r) => {
          if (!active || !r.ok) return;
          const p = (await r.json()) as {
            full_name?: string | null;
            area_id?: string | null;
            email?: string | null;
            mobile?: string | null;
          } | null;
          if (!p) return;
          if (p.full_name) setName((curr) => curr || p.full_name!);
          if (p.area_id && !defaultAreaId) setAreaId(p.area_id);
          if (p.email) setEmail((curr) => curr || p.email!);
          if (p.mobile) setMobile((curr) => curr || p.mobile!);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [open, defaultSubjectId, defaultLevelId, defaultCityId, defaultAreaId, defaultMode, role]);

  useEffect(() => {
    if (!areaId || cityId || areas.length === 0) return;
    const hit = areas.find((a) => a.id === areaId);
    if (hit?.city_id) setCityId(hit.city_id);
  }, [areaId, cityId, areas]);

  const subjectAutocompleteOptions = useMemo<AutocompleteOption[]>(
    () =>
      subjectOptions.map((opt) => ({
        value: `${opt.subject_id}|${opt.level_id}`,
        label: opt.label,
      })),
    [subjectOptions]
  );

  const cityOptions = useMemo<AutocompleteOption[]>(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const a of areas) {
      const cityName = a.city_name || "City";
      const prev = map.get(a.city_id);
      if (prev) prev.count += 1;
      else map.set(a.city_id, { name: cityName, count: 1 });
    }
    return Array.from(map.entries())
      .map(([id, info]) => ({
        value: id,
        label: info.name,
        subtitle: `${info.count} ${info.count === 1 ? "area" : "areas"}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas]);

  const cityAreas = useMemo<AutocompleteOption[]>(() => {
    if (!cityId) return [];
    return areas
      .filter((a) => a.city_id === cityId)
      .map((a) => ({ value: a.id, label: a.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas, cityId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const otpLength = caps?.otp_length ?? 6;
  const ttlMinutes = Math.max(1, Math.round((caps?.otp_ttl_seconds ?? 300) / 60));
  const showChannelToggle = Boolean(caps?.email_auth_enabled && caps?.sms_auth_enabled);
  const leadFeatureDisabled = Boolean(caps && caps.features.lead_generation === false && !isPreview);
  const authDisabled = Boolean(caps && caps.auth_mode === "DISABLED" && !isPreview);
  const submissionBlocked = leadFeatureDisabled || authDisabled;
  const requireGuardian = caps?.require_guardian_for_minors ?? true;
  const isMinor =
    requireGuardian &&
    (age.trim() === "" || !Number.isFinite(Number(age)) || Number(age) < 18);
  const [activeSubjectId, activeLevelId] = selectedSubjectKey
    ? selectedSubjectKey.split("|")
    : [defaultSubjectId, defaultLevelId];

  const handleProceed = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (submissionBlocked) {
      setError(
        caps?.auth_unavailable_reason ||
          "Submitting requirements is currently disabled. Please check back later."
      );
      return;
    }
    if (!activeSubjectId || !activeLevelId) {
      setError("Select a subject and level before continuing.");
      return;
    }
    if (!areaId) {
      setError("Select an active locality before continuing.");
      return;
    }
    const target = channel === "EMAIL" ? email.trim().toLowerCase() : mobile.trim();
    if (!name.trim()) {
      setError(
        channel === "EMAIL"
          ? "Enter your name and a valid email address."
          : "Enter your name and a valid 10-digit Indian mobile number."
      );
      return;
    }
    if (channel === "EMAIL" && !EMAIL_RE.test(target)) {
      setError("Enter your name and a valid email address.");
      return;
    }
    if (channel === "SMS" && !/^[6-9]\d{9}$/.test(target)) {
      setError("Enter your name and a valid 10-digit Indian mobile number.");
      return;
    }
    const bMin = Number(budgetMin);
    const bMax = Number(budgetMax);
    if (
      budgetMin.trim() === "" ||
      budgetMax.trim() === "" ||
      !Number.isFinite(bMin) ||
      !Number.isFinite(bMax) ||
      bMin < 0 ||
      bMax < 0 ||
      bMin > bMax ||
      bMax > 1_000_000
    ) {
      setError("Enter a valid monthly budget range (min ≤ max, ₹0–₹10,00,000).");
      return;
    }
    if (!consent) {
      setError("DPDP Act 2023 consent is required before submitting.");
      return;
    }
    const guardianTarget =
      channel === "EMAIL" ? guardianEmail.trim().toLowerCase() : guardianMobile.trim();
    if (isMinor) {
      if (channel === "EMAIL" && !EMAIL_RE.test(guardianTarget)) {
        setError(
          "Because declared age is under 18, a separate parent/guardian email address is required for verification."
        );
        return;
      }
      if (channel === "SMS" && !/^[6-9]\d{9}$/.test(guardianTarget)) {
        setError(
          "Because declared age is under 18, a separate parent/guardian mobile number is required for verification."
        );
        return;
      }
      if (guardianTarget === target) {
        setError(
          `Parent/guardian ${channel === "EMAIL" ? "email address" : "mobile number"} must be different from the student's.`
        );
        return;
      }
    }

    setLoading(true);
    try {
      const otpRes = await requestOtp(target, "LEAD_SUBMIT", channel);
      if (isMinor) {
        await requestOtp(guardianTarget, "PARENTAL_CONSENT", channel);
      }
      setResendCooldown(otpRes.resend_cooldown_secs ?? caps?.otp_resend_cooldown_secs ?? 45);
      setStep("OTP");
      const previewCode = "12345678".slice(0, otpLength);
      showToast(
        isPreview
          ? isMinor
            ? `Student & Guardian codes sent (preview: ${previewCode})`
            : `Verification code sent (preview code: ${previewCode})`
          : isMinor
          ? `Verification codes sent via ${channel === "EMAIL" ? "email" : "SMS"} to student and guardian.`
          : `Verification code sent to your ${channel === "EMAIL" ? "email address" : "mobile"}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to request verification code");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAndSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (otp.trim().length !== otpLength) {
      setError(`Enter the full ${otpLength}-digit verification code.`);
      return;
    }
    if (isMinor && guardianOtp.trim().length !== otpLength) {
      setError(`Enter the full ${otpLength}-digit guardian verification code.`);
      return;
    }
    setLoading(true);
    try {
      await verifyOtp({
        ...(channel === "EMAIL"
          ? { email: email.trim().toLowerCase(), channel: "EMAIL" as const }
          : { mobile: mobile.trim(), channel: "SMS" as const }),
        otp_code: otp.trim(),
        purpose: "LEAD_SUBMIT",
        consent_accepted: true,
        declared_age: Number(age),
        guardian_mobile: isMinor && channel === "SMS" ? guardianMobile.trim() : undefined,
        guardian_email:
          isMinor && channel === "EMAIL" ? guardianEmail.trim().toLowerCase() : undefined,
        guardian_channel: isMinor ? channel : undefined,
        guardian_otp_code: isMinor ? guardianOtp.trim() : undefined,
      });
      const res = await submitStudentRequirement({
        subject_id: activeSubjectId,
        level_id: activeLevelId,
        area_id: areaId,
        teaching_mode: mode,
        preferred_timing: timing,
        class_frequency: classFrequency.trim() || undefined,
        budget_min: Number(budgetMin),
        budget_max: Number(budgetMax),
        contact_name: name.trim(),
        ...(channel === "EMAIL"
          ? { contact_email: email.trim().toLowerCase() }
          : { contact_mobile: mobile.trim() }),
        consent_accepted: true,
        declared_age: Number(age),
      });
      setStudentSessionMode("OTP_TEMP");
      void refreshSession();
      setFlaggedForReview(Boolean(res.flagged_for_admin_review));
      setCreatedLeadId(res.lead_id);
      setStep("DONE");
      showToast(
        res.flagged_for_admin_review
          ? "Requirement received and queued for review."
          : "Requirement submitted — matching local tutors now."
      );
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
    >
      <div className="gk-card gk-modal-panel w-full max-w-lg max-h-[92vh] overflow-y-auto">
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2 id="req-modal-title" className="text-base font-bold text-[var(--dark)]">
              Post Tuition Requirement (Auto-Matched)
            </h2>
            <p className="text-xs text-[var(--mid)] leading-relaxed">
              {preselectedTutorName
                ? `Auto-matched across eligible local tutors (starting with ${preselectedTutorName}'s subject & area). Contact stays hidden until acceptance.`
                : "Takes about 1 minute · Contact stays hidden until a matched tutor accepts"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-[var(--surface2)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-step visual progress bar */}
        <div className="px-5 pt-3.5 flex items-center gap-2 text-xs font-semibold">
          {[
            { id: "FORM", label: "1. Details" },
            { id: "OTP", label: "2. Verify" },
            { id: "DONE", label: "3. Sent" },
          ].map((s, idx) => {
            const active = step === s.id;
            const passed =
              (step === "OTP" && idx === 0) || (step === "DONE" && idx <= 1);
            return (
              <div key={s.id} className="flex-1 flex flex-col gap-1">
                <span className={active ? "text-[var(--brand)]" : passed ? "text-[var(--green)]" : "text-[var(--muted)]"}>
                  {s.label}
                </span>
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    active ? "bg-[var(--brand)]" : passed ? "bg-[var(--green)]" : "bg-[var(--surface2)]"
                  }`}
                />
              </div>
            );
          })}
        </div>

        <div className="p-5">
          {submissionBlocked && (
            <div className="mb-4 rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 text-xs text-[var(--dark3)] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
              <span>
                {caps?.auth_unavailable_reason ||
                  "Submitting new tuition requirements is currently unavailable. You can still browse tutors anonymously."}
              </span>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 rounded-lg bg-[var(--red-light)] border border-[var(--red)]/20 px-3 py-2 text-xs text-[var(--red)] font-medium">
              {error}
            </div>
          )}

          {step === "FORM" && (
            <form onSubmit={handleProceed} noValidate className="space-y-3.5">
              {showChannelToggle && (
                <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => {
                      setChannel("EMAIL");
                      setError(null);
                    }}
                    className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      channel === "EMAIL" ? "bg-[var(--brand-solid)] text-white" : "text-[var(--dark3)]"
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" /> Verify via Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setChannel("SMS");
                      setError(null);
                    }}
                    className={`py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      channel === "SMS" ? "bg-[var(--brand-solid)] text-white" : "text-[var(--dark3)]"
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" /> Verify via SMS
                  </button>
                </div>
              )}

              <div>
                <label htmlFor="req-subject" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Subject &amp; Class
                </label>
                <AutocompleteSelect
                  id="req-subject"
                  ariaLabel="Subject and Class"
                  value={selectedSubjectKey}
                  options={subjectAutocompleteOptions}
                  placeholder="Search subject, class, or board..."
                  emptyText="No active subjects available"
                  onChange={(val) => setSelectedSubjectKey(val)}
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="req-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Student / Parent Name
                  </label>
                  <input
                    id="req-name"
                    autoComplete="name"
                    className="gk-input"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Aarav Mehta"
                  />
                </div>
                {channel === "EMAIL" ? (
                  <div>
                    <label htmlFor="req-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                      Email Address
                    </label>
                    <input
                      id="req-email"
                      type="email"
                      autoComplete="email"
                      className="gk-input"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                    />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="req-mobile" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                      Mobile Number (India)
                    </label>
                    <input
                      id="req-mobile"
                      autoComplete="tel-national"
                      className="gk-input"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
                      placeholder="9XXXXXXXXX"
                      maxLength={10}
                    />
                  </div>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label htmlFor="req-city" className="h-5 flex items-center text-xs font-semibold text-[var(--dark3)] mb-1">
                    City
                  </label>
                  <AutocompleteSelect
                    id="req-city"
                    ariaLabel="City"
                    value={cityId}
                    options={cityOptions}
                    placeholder="Select city..."
                    emptyText="No active cities"
                    onChange={(val) => {
                      setCityId(val);
                      setAreaId("");
                    }}
                  />
                </div>
                <div>
                  <div className="h-5 flex items-center justify-between mb-1">
                    <label htmlFor="req-area" className="text-xs font-semibold text-[var(--dark3)]">
                      Area / Locality
                    </label>
                    <button
                      type="button"
                      disabled={locating}
                      onClick={handleDetectArea}
                      className="text-xs font-semibold text-[var(--brand)] hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {locating ? "Detecting…" : "Use GPS"}
                    </button>
                  </div>
                  <AutocompleteSelect
                    id="req-area"
                    ariaLabel="Area or Locality"
                    disabled={!cityId}
                    value={areaId}
                    options={cityAreas}
                    placeholder={cityId ? "Select area..." : "Select a city first"}
                    emptyText="No active areas in this city"
                    onChange={(val) => setAreaId(val)}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="req-age" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Student&apos;s Age
                </label>
                <input
                  id="req-age"
                  className="gk-input"
                  type="number"
                  min={5}
                  max={99}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                />
              </div>

              {isMinor && (
                <div className="rounded-lg bg-[var(--amber-light)] border border-[var(--amber)]/30 p-3 space-y-1.5">
                  <div className="text-xs font-bold text-[var(--amber)]">
                    Parent / Guardian Consent Required
                  </div>
                  <p className="text-[11px] text-[var(--dark3)]">
                    For students under 18, a guardian {channel === "EMAIL" ? "email address" : "mobile number"} must verify consent via one-time code.
                  </p>
                  {channel === "EMAIL" ? (
                    <div>
                      <label htmlFor="req-guardian-email" className="sr-only">
                        Parent or guardian email address
                      </label>
                      <input
                        id="req-guardian-email"
                        type="email"
                        className="gk-input"
                        value={guardianEmail}
                        onChange={(e) => setGuardianEmail(e.target.value)}
                        placeholder="parent@example.com"
                      />
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="req-guardian-mobile" className="sr-only">
                        Parent or guardian mobile number
                      </label>
                      <input
                        id="req-guardian-mobile"
                        className="gk-input"
                        value={guardianMobile}
                        onChange={(e) => setGuardianMobile(e.target.value.replace(/\D/g, ""))}
                        placeholder="Guardian 10-digit mobile"
                        maxLength={10}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="req-mode" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Class Mode
                  </label>
                  <AutocompleteSelect
                    id="req-mode"
                    ariaLabel="Class Mode"
                    value={mode}
                    options={MODE_OPTIONS}
                    placeholder="Select mode..."
                    onChange={(val) => setMode((val as TeachingMode) || "BOTH")}
                  />
                </div>
                <div>
                  <label htmlFor="req-budget-min" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Budget Min (₹)
                  </label>
                  <input
                    id="req-budget-min"
                    className="gk-input"
                    type="number"
                    value={budgetMin}
                    onChange={(e) => setBudgetMin(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="req-budget-max" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Budget Max (₹)
                  </label>
                  <input
                    id="req-budget-max"
                    className="gk-input"
                    type="number"
                    value={budgetMax}
                    onChange={(e) => setBudgetMax(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="req-timing" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Preferred Timing
                  </label>
                  <input
                    id="req-timing"
                    className="gk-input"
                    value={timing}
                    onChange={(e) => setTiming(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="req-frequency" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Class Frequency
                  </label>
                  <AutocompleteSelect
                    id="req-frequency"
                    ariaLabel="Class Frequency"
                    value={classFrequency}
                    options={FREQUENCY_OPTIONS}
                    placeholder="Select frequency..."
                    onChange={(val) => setClassFrequency(val || "5 classes / week")}
                  />
                </div>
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
                  and consent to processing this requirement under the DPDP Act 2023. My{" "}
                  {channel === "EMAIL" ? "email address" : "mobile"} is shared only with the tutor who accepts this lead.
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={onClose} className="gk-btn-outline">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading || submissionBlocked}
                  className="gk-btn-primary disabled:opacity-50"
                >
                  {loading
                    ? "Sending Code…"
                    : channel === "EMAIL"
                    ? "Send Code & Continue"
                    : "Send OTP & Continue"}
                </button>
              </div>
            </form>
          )}

          {step === "OTP" && (
            <form onSubmit={handleVerifyAndSubmit} className="space-y-4">
              <div className="rounded-lg bg-[var(--blue-light)] p-3 text-xs text-[var(--blue)] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  Enter the {otpLength}-digit code sent to{" "}
                  <strong>{channel === "EMAIL" ? email : `+91 ${mobile}`}</strong>. Valid for{" "}
                  {ttlMinutes} minute(s).
                  {isPreview && (
                    <> Preview code: <strong>{"12345678".slice(0, otpLength)}</strong>.</>
                  )}
                </div>
              </div>
                <div>
                  <label htmlFor="req-otp" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    {otpLength}-Digit Verification Code
                  </label>
                  <input
                    id="req-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="gk-input text-center text-lg font-mono tracking-[0.4em]"
                    maxLength={otpLength}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder={"0".repeat(otpLength)}
                  />
                </div>
              {isMinor && (
                <div>
                  <label htmlFor="req-guardian-otp" className="text-xs font-semibold text-[var(--amber)] block mb-1">
                    Guardian {otpLength}-Digit Verification Code
                  </label>
                  <input
                    id="req-guardian-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="gk-input text-center text-lg font-mono tracking-[0.4em]"
                    maxLength={otpLength}
                    value={guardianOtp}
                    onChange={(e) => setGuardianOtp(e.target.value.replace(/\D/g, ""))}
                    placeholder={"0".repeat(otpLength)}
                  />
                </div>
              )}
              <div className="text-xs text-[var(--mid)]">
                <button
                  type="button"
                  disabled={resendCooldown > 0 || loading}
                  onClick={(e) => void handleProceed(e as unknown as React.FormEvent)}
                  className="font-semibold text-[var(--brand)] disabled:text-[var(--muted)] cursor-pointer"
                >
                  {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend verification code"}
                </button>
              </div>
              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep("FORM");
                  }}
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
                {flaggedForReview ? (
                  <>
                    Request <strong>{createdLeadId}</strong> has been received and flagged for platform admin review before routing. Your contact details remain private.
                  </>
                ) : (
                  <>
                    Request <strong>{createdLeadId}</strong> has been received and matched with eligible local tutors. The first matched tutor receives an exclusive response window — your contact details stay hidden until they accept.
                  </>
                )}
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
