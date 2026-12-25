"use client";

import React, { useState } from "react";
import { CheckCircle2, FileUp, ShieldCheck } from "lucide-react";
import { MOCK_AREAS } from "@/lib/mock-data";
import { useRole } from "@/lib/role-context";
import { StatusBadge } from "@/components/StatusBadge";
import type { ClassType, TeachingMode } from "@/lib/types";

const STEP_META = [
  { step: 1, title: "Personal", weight: 25 },
  { step: 2, title: "Academic", weight: 30 },
  { step: 3, title: "Logistics", weight: 20 },
  { step: 4, title: "Documents", weight: 25 },
];

export default function TutorWizardPage() {
  const { showToast } = useRole();
  const [step, setStep] = useState(1);

  // Step 1
  const [bio, setBio] = useState("M.Sc. Physics tutor specializing in CBSE Class 11–12 & JEE.");
  const [yearsExp, setYearsExp] = useState("6");
  const [hasPhoto, setHasPhoto] = useState(true);

  // Step 2 (max 20 subjects)
  const [stream, setStream] = useState("Science");
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>([
    "Physics (Class 11–12)",
    "Mathematics (Class 9–10)",
  ]);

  // Step 3 (max 5 single-city service areas)
  const [teachingMode, setTeachingMode] = useState<TeachingMode>("BOTH");
  const [classType, setClassType] = useState<ClassType>("SINGLE");
  const [selectedAreas, setSelectedAreas] = useState<string[]>(["area-dharampeth", "area-ramdaspeth"]);

  // Step 4
  const [govIdUploaded, setGovIdUploaded] = useState(false);
  const [eduUploaded, setEduUploaded] = useState(false);
  const [subjDocUploaded, setSubjDocUploaded] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const step1Complete = Boolean(bio.trim() && yearsExp && hasPhoto);
  const step2Complete = Boolean(stream && selectedSubjects.length > 0);
  const step3Complete = Boolean(teachingMode && classType && selectedAreas.length > 0);
  const step4Complete = govIdUploaded && eduUploaded && subjDocUploaded;

  const completeness =
    (step1Complete ? 25 : 0) +
    (step2Complete ? 30 : 0) +
    (step3Complete ? 20 : 0) +
    (step4Complete ? 25 : 0);

  const toggleArea = (id: string) => {
    const area = MOCK_AREAS.find((a) => a.id === id);
    if (!area) return;
    if (selectedAreas.includes(id)) {
      setSelectedAreas((prev) => prev.filter((x) => x !== id));
      return;
    }
    if (selectedAreas.length >= 5) {
      showToast("SERVICE_AREA_LIMIT_REACHED: Max 5 service areas allowed.");
      return;
    }
    const existingCity = MOCK_AREAS.find((a) => a.id === selectedAreas[0])?.city_id;
    if (existingCity && existingCity !== area.city_id) {
      showToast("Single-city constraint: all service areas must be within the same city.");
      return;
    }
    setSelectedAreas((prev) => [...prev, id]);
  };

  const toggleSubject = (label: string) => {
    if (selectedSubjects.includes(label)) {
      setSelectedSubjects((prev) => prev.filter((x) => x !== label));
    } else if (selectedSubjects.length < 20) {
      setSelectedSubjects((prev) => [...prev, label]);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">
            4-Step Tutor Profile Wizard
          </h1>
          <p className="text-sm text-[var(--mid)]">
            Exact Blueprint §2.3 completeness weights: Personal (25%) · Academic (30%) · Logistics (20%) · Documents (25%).
          </p>
        </div>
        <div className="gk-card px-4 py-2 text-center">
          <div className="text-xl font-extrabold text-[var(--brand)]">
            {completeness}%
          </div>
          <div className="text-[10px] font-semibold uppercase text-[var(--mid)]">
            Completeness
          </div>
        </div>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {STEP_META.map((s) => {
          const done =
            (s.step === 1 && step1Complete) ||
            (s.step === 2 && step2Complete) ||
            (s.step === 3 && step3Complete) ||
            (s.step === 4 && step4Complete);
          return (
            <button
              key={s.step}
              type="button"
              onClick={() => setStep(s.step)}
              className={`rounded-xl p-3 border text-left transition-colors cursor-pointer ${
                step === s.step
                  ? "bg-[var(--brand-light)] border-[var(--brand)] text-[var(--brand)]"
                  : done
                  ? "bg-[var(--green-light)]/60 border-[var(--green)]/30 text-[var(--green)]"
                  : "bg-white border-[var(--border)] text-[var(--dark3)]"
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Step {s.step}</span>
                <span>{s.weight}%</span>
              </div>
              <div className="mt-0.5 text-sm font-semibold">{s.title}</div>
            </button>
          );
        })}
      </div>

      {submitted ? (
        <div className="gk-card p-8 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 mx-auto text-[var(--green)]" />
          <h2 className="text-lg font-bold text-[var(--dark)]">
            Submitted for Main Admin Verification!
          </h2>
          <p className="text-xs text-[var(--mid)] max-w-md mx-auto">
            Account status transitioned from <strong>PENDING → UNDER_REVIEW</strong>. Documents passed staging upload and are queued for ClamAV + Aadhaar OCR masking.
          </p>
        </div>
      ) : (
        <div className="gk-card p-6 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-[var(--dark)]">
                Step 1 — Personal Information (25%)
              </h2>
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Bio (Freely editable post-approval)
                </label>
                <textarea
                  className="gk-input min-h-[100px]"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Years of Experience
                  </label>
                  <input
                    className="gk-input"
                    type="number"
                    min={0}
                    value={yearsExp}
                    onChange={(e) => setYearsExp(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Profile Photo
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setHasPhoto(true);
                      showToast("Photo uploaded to private S3 key.");
                    }}
                    className="gk-btn-outline w-full text-xs"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    {hasPhoto ? "Photo Uploaded (Click to Replace)" : "Upload Photo"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-[var(--dark)]">
                  Step 2 — Academic Profile (30%)
                </h2>
                <StatusBadge variant="amber">Locked Post-Approval</StatusBadge>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Stream
                </label>
                <select
                  className="gk-input"
                  value={stream}
                  onChange={(e) => setStream(e.target.value)}
                >
                  <option>Science</option>
                  <option>Commerce</option>
                  <option>Arts</option>
                  <option>General</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-2">
                  Select Subjects (Max 20 · {selectedSubjects.length} selected)
                </label>
                <div className="flex flex-wrap gap-2">
                  {[
                    "Physics (Class 11–12)",
                    "Mathematics (Class 9–10)",
                    "Chemistry (Class 11–12)",
                    "Biology (NEET UG)",
                    "Accountancy (Class 11–12)",
                    "Python (Beginner)",
                  ].map((label) => {
                    const active = selectedSubjects.includes(label);
                    return (
                      <button
                        key={label}
                        type="button"
                        onClick={() => toggleSubject(label)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          active
                            ? "bg-[var(--brand)] text-white border-[var(--brand)]"
                            : "bg-white text-[var(--dark3)] border-[var(--border)]"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-[var(--dark)]">
                Step 3 — Logistics &amp; Service Areas (20%)
              </h2>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Teaching Mode
                  </label>
                  <select
                    className="gk-input"
                    value={teachingMode}
                    onChange={(e) => setTeachingMode(e.target.value as TeachingMode)}
                  >
                    <option value="BOTH">Both Online &amp; Offline</option>
                    <option value="ONLINE">Online Only</option>
                    <option value="OFFLINE">Offline Only</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Class Type
                  </label>
                  <select
                    className="gk-input"
                    value={classType}
                    onChange={(e) => setClassType(e.target.value as ClassType)}
                  >
                    <option value="SINGLE">Single (1-on-1)</option>
                    <option value="GROUP">Group</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-[var(--dark3)] block mb-2">
                  Service Areas (Max 5 · Single-city constraint · {selectedAreas.length}/5)
                </label>
                <div className="flex flex-wrap gap-2">
                  {MOCK_AREAS.map((area) => {
                    const active = selectedAreas.includes(area.id);
                    return (
                      <button
                        key={area.id}
                        type="button"
                        onClick={() => toggleArea(area.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          active
                            ? "bg-[var(--brand-light)] text-[var(--brand)] border-[var(--brand)]"
                            : "bg-white text-[var(--dark3)] border-[var(--border)]"
                        }`}
                      >
                        {area.name} ({area.city_name})
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-[var(--dark)]">
                Step 4 — Verification Documents (25%)
              </h2>
              <div className="rounded-lg bg-[var(--blue-light)]/70 p-3 text-xs text-[var(--blue)] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  Direct pre-signed S3 staging upload → <strong>Stage 1: ClamAV virus scan</strong> → <strong>Stage 2: Server-side Aadhaar OCR masking</strong> (first 8 digits → XXXX-XXXX). Confidence &lt; 90% routes to Staff Manual Redaction Queue.
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setGovIdUploaded(true);
                    showToast("Government ID staged for ClamAV + OCR masking");
                  }}
                  className={`p-4 rounded-xl border text-left space-y-1 cursor-pointer ${
                    govIdUploaded
                      ? "bg-[var(--green-light)]/60 border-[var(--green)]/30"
                      : "bg-[var(--surface)] border-[var(--border)]"
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--dark)]">
                    Government ID (5MB max)
                  </div>
                  <div className="text-[11px] text-[var(--mid)]">
                    {govIdUploaded ? "✓ Staged (VIRUS_SCAN_OK)" : "Aadhaar / Passport / Voter ID"}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEduUploaded(true);
                    showToast("Educational degree staged for ClamAV scan");
                  }}
                  className={`p-4 rounded-xl border text-left space-y-1 cursor-pointer ${
                    eduUploaded
                      ? "bg-[var(--green-light)]/60 border-[var(--green)]/30"
                      : "bg-[var(--surface)] border-[var(--border)]"
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--dark)]">
                    Educational Doc (10MB max)
                  </div>
                  <div className="text-[11px] text-[var(--mid)]">
                    {eduUploaded ? "✓ Staged (VIRUS_SCAN_OK)" : "Degree / Marksheet"}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubjDocUploaded(true);
                    showToast("Subject qualification doc staged");
                  }}
                  className={`p-4 rounded-xl border text-left space-y-1 cursor-pointer ${
                    subjDocUploaded
                      ? "bg-[var(--green-light)]/60 border-[var(--green)]/30"
                      : "bg-[var(--surface)] border-[var(--border)]"
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--dark)]">
                    Subject Qualification
                  </div>
                  <div className="text-[11px] text-[var(--mid)]">
                    {subjDocUploaded ? "✓ Staged (VIRUS_SCAN_OK)" : "At least 1 per subject"}
                  </div>
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-between pt-3 border-t border-[var(--border)]">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => s - 1)}
              className="gk-btn-outline text-xs disabled:opacity-40"
            >
              Previous
            </button>
            {step < 4 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="gk-btn-primary text-xs"
              >
                Save &amp; Next Step
              </button>
            ) : (
              <button
                type="button"
                disabled={completeness < 100}
                onClick={async () => {
                  await fetch("/api/v1/tutor/submit-for-verification", {
                    method: "POST",
                    credentials: "same-origin",
                  }).catch(() => {});
                  setSubmitted(true);
                  showToast("Profile submitted for Main Admin verification!");
                }}
                className="gk-btn-primary text-xs"
              >
                Submit for Verification ({completeness}%)
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
