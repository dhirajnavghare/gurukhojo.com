"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileUp, Search, ShieldCheck } from "lucide-react";
import { fetchSearchData } from "@/lib/api";
import { useRole } from "@/lib/role-context";
import { humanizeStatus, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import type {
  AreaPublic,
  ClassType,
  SubjectHierarchyFull,
  TeachingMode,
} from "@/lib/types";

interface SubjectOption {
  subject_id: string;
  level_id: string;
  label: string;
}

interface TutorDocRow {
  id: string;
  doc_type: string;
  subject_id?: string | null;
  original_name: string;
  status: string;
}

const STEP_META = [
  { step: 1, title: "Personal", weight: 25 },
  { step: 2, title: "Academic", weight: 30 },
  { step: 3, title: "Logistics", weight: 20 },
  { step: 4, title: "Documents", weight: 25 },
];

function flattenSubjects(categories: SubjectHierarchyFull[]): SubjectOption[] {
  const out: SubjectOption[] = [];
  for (const cat of categories) {
    for (const board of cat.boards) {
      for (const lvl of board.levels) {
        for (const s of lvl.subjects) {
          out.push({
            subject_id: s.id,
            level_id: lvl.id,
            label: `${s.name} · ${lvl.name}`,
          });
        }
      }
    }
  }
  return out;
}

export default function TutorWizardPage() {
  const { showToast } = useRole();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reference metadata from live API
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [subjectOptions, setSubjectOptions] = useState<SubjectOption[]>([]);

  // Step 1
  const [bio, setBio] = useState("");
  const [yearsExp, setYearsExp] = useState("0");
  const [photoKey, setPhotoKey] = useState("");
  const [isVerified, setIsVerified] = useState(false);

  // Step 2 (max 20 subjects)
  const [stream, setStream] = useState("Science");
  const [selectedSubjectKeys, setSelectedSubjectKeys] = useState<string[]>([]);
  const [savedSubjectIds, setSavedSubjectIds] = useState<string[]>([]);
  const [reqSubjName, setReqSubjName] = useState("");
  const [reqSubjLevelId, setReqSubjLevelId] = useState("");
  const [reqSubjReason, setReqSubjReason] = useState("");
  const [reqSubjBusy, setReqSubjBusy] = useState(false);

  const handleRequestSubject = async () => {
    const clean = reqSubjName.trim();
    if (!clean) return;
    setReqSubjBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/tutor/subjects/request", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requested_name: clean,
          level_id: reqSubjLevelId || undefined,
          reason: reqSubjReason.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not submit subject addition request.");
        return;
      }
      setReqSubjName("");
      setReqSubjLevelId("");
      setReqSubjReason("");
      showToast("Subject addition request sent to Main Admin for review.");
    } catch {
      setError("Network error submitting subject request.");
    } finally {
      setReqSubjBusy(false);
    }
  };

  // Step 3 (max 5 single-city service areas)
  const [teachingMode, setTeachingMode] = useState<TeachingMode>("BOTH");
  const [classType, setClassType] = useState<ClassType>("SINGLE");
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [subjectFilter, setSubjectFilter] = useState("");
  const [areaFilter, setAreaFilter] = useState("");

  // Step 4
  const [docs, setDocs] = useState<TutorDocRow[]>([]);
  const [govDocType, setGovDocType] = useState<"VOTER_ID" | "PASSPORT" | "AADHAAR">("VOTER_ID");
  const [qualSubjectId, setQualSubjectId] = useState("");
  const [serverCompleteness, setServerCompleteness] = useState<number | null>(null);
  const [submittedStatus, setSubmittedStatus] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [{ data }, profileRes, docsRes] = await Promise.all([
        fetchSearchData(),
        fetch("/api/v1/tutor/profile", { credentials: "same-origin" }),
        fetch("/api/v1/tutor/documents", { credentials: "same-origin" }),
      ]);
      setAreas(data.areas);
      setSubjectOptions(flattenSubjects(data.categories));

      if (profileRes.ok) {
        const p = await profileRes.json();
        if (typeof p.bio === "string") setBio(p.bio);
        if (p.years_experience !== null && p.years_experience !== undefined) {
          setYearsExp(String(p.years_experience));
        }
        if (typeof p.photo_s3_key === "string") setPhotoKey(p.photo_s3_key);
        if (typeof p.stream === "string" && p.stream) setStream(p.stream);
        if (p.teaching_mode) setTeachingMode(p.teaching_mode as TeachingMode);
        if (p.class_type) setClassType(p.class_type as ClassType);
        if (p.is_verified) setIsVerified(true);
        if (typeof p.profile_completeness === "number") {
          setServerCompleteness(p.profile_completeness);
        }
        if (Array.isArray(p.subject_pairs)) {
          const pairs = p.subject_pairs.map(
            (pair: { subject_id: string; level_id: string }) => `${pair.subject_id}|${pair.level_id}`
          );
          setSelectedSubjectKeys(pairs);
          setSavedSubjectIds(
            Array.from(
              new Set(p.subject_pairs.map((pair: { subject_id: string }) => String(pair.subject_id)))
            )
          );
        }
        if (Array.isArray(p.service_area_ids)) {
          setSelectedAreas(p.service_area_ids.map(String));
        }
      } else {
        const body = await profileRes.json().catch(() => null);
        setError(body?.message || "Unable to load tutor profile.");
      }

      if (docsRes.ok) {
        const d = await docsRes.json();
        setDocs(Array.isArray(d.documents) ? d.documents : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load onboarding data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const docCounts = useMemo(() => {
    const valid = docs.filter((d) =>
      ["APPROVED", "VIRUS_SCAN_OK", "PENDING", "MANUAL_REDACTION_REQUIRED"].includes(d.status)
    );
    const govId = valid.filter((d) => ["AADHAAR", "PASSPORT", "VOTER_ID"].includes(d.doc_type)).length;
    const edu = valid.filter((d) => ["DEGREE_CERTIFICATE", "MARKSHEET"].includes(d.doc_type)).length;
    const subjDocs = valid.filter((d) => d.doc_type === "SUBJECT_QUALIFICATION");
    const mappedSubjectIds = new Set(
      subjDocs.map((d) => d.subject_id).filter((id): id is string => Boolean(id))
    );
    const selectedSubjectIds = Array.from(new Set(selectedSubjectKeys.map((k) => k.split("|")[0])));
    const coveredByMap = selectedSubjectIds.filter((sid) => mappedSubjectIds.has(sid)).length;
    const missingSubjects = selectedSubjectIds.filter((sid) => !mappedSubjectIds.has(sid));
    const hasPerSubjectProof =
      selectedSubjectIds.length > 0 &&
      (coveredByMap === selectedSubjectIds.length || subjDocs.length >= selectedSubjectIds.length);
    return {
      govId,
      edu,
      subj: subjDocs.length,
      selectedSubjectCount: selectedSubjectIds.length,
      coveredByMap,
      missingSubjects,
      hasPerSubjectProof,
    };
  }, [docs, selectedSubjectKeys]);

  const step1Complete = Boolean(bio.trim() && yearsExp !== "" && photoKey);
  const step2Complete = Boolean(stream && selectedSubjectKeys.length > 0);
  const step3Complete = Boolean(teachingMode && classType && selectedAreas.length > 0);
  const step4Complete =
    docCounts.govId >= 1 &&
    docCounts.edu >= 1 &&
    docCounts.hasPerSubjectProof;

  const computedCompleteness =
    (step1Complete ? 25 : 0) +
    (step2Complete ? 30 : 0) +
    (step3Complete ? 20 : 0) +
    (step4Complete ? 25 : 0);

  const toggleArea = (id: string) => {
    const area = areas.find((a) => a.id === id);
    if (!area) return;
    if (selectedAreas.includes(id)) {
      setSelectedAreas((prev) => prev.filter((x) => x !== id));
      return;
    }
    if (selectedAreas.length >= 5) {
      showToast("SERVICE_AREA_LIMIT_REACHED: Max 5 service areas allowed.");
      return;
    }
    const existingCity = areas.find((a) => a.id === selectedAreas[0])?.city_id;
    if (existingCity && existingCity !== area.city_id) {
      showToast("Single-city constraint: all service areas must be within the same city.");
      return;
    }
    setSelectedAreas((prev) => [...prev, id]);
  };

  const toggleSubject = (key: string) => {
    if (isVerified) {
      showToast("Subjects are locked post-approval. Submit an Update Request from /tutor/profile.");
      return;
    }
    if (selectedSubjectKeys.includes(key)) {
      setSelectedSubjectKeys((prev) => prev.filter((x) => x !== key));
    } else if (selectedSubjectKeys.length < 20) {
      setSelectedSubjectKeys((prev) => [...prev, key]);
    } else {
      showToast("SUBJECT_LIMIT_REACHED: Max 20 subjects allowed.");
    }
  };

  const uploadDocument = async (
    file: File,
    docType: "AADHAAR" | "PASSPORT" | "VOTER_ID" | "DEGREE_CERTIFICATE" | "SUBJECT_QUALIFICATION" | "OTHER"
  ) => {
    setError(null);
    setUploading(docType);
    try {
      const form = new FormData();
      form.append("doc_type", docType);
      if (docType === "SUBJECT_QUALIFICATION" && qualSubjectId) {
        form.append("subject_id", qualSubjectId);
      }
      form.append("file", file);
      const res = await fetch("/api/v1/tutor/documents", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Document upload failed.");
        return;
      }
      if (docType === "OTHER" && body?.s3_key) {
        const parsedExp =
          yearsExp.trim() !== "" && Number.isInteger(Number(yearsExp))
            ? Number(yearsExp)
            : undefined;
        const saveRes = await fetch("/api/v1/tutor/profile", {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            bio: bio.trim() || undefined,
            ...(parsedExp !== undefined ? { years_experience: parsedExp } : {}),
            photo_s3_key: body.s3_key,
          }),
        });
        const saveBody = await saveRes.json().catch(() => null);
        if (!saveRes.ok) {
          setError(saveBody?.message || "Photo uploaded, but saving it to your profile failed. Please retry.");
          return;
        }
        setPhotoKey(body.s3_key);
        if (typeof saveBody?.profile_completeness === "number") {
          setServerCompleteness(saveBody.profile_completeness);
        }
        showToast("Profile photo uploaded and saved.");
      } else {
        setDocs((prev) => [
          {
            id: String(body?.document_id || Date.now()),
            doc_type: docType,
            subject_id: docType === "SUBJECT_QUALIFICATION" && qualSubjectId ? qualSubjectId : null,
            original_name: file.name,
            status: String(body?.status || "VIRUS_SCAN_OK"),
          },
          ...prev,
        ]);
        if (typeof body?.profile_completeness === "number") {
          setServerCompleteness(body.profile_completeness);
        }
        showToast(`Uploaded ${file.name} (${body?.status || "staged"}).`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload request failed.");
    } finally {
      setUploading(null);
    }
  };

  const saveStep = async (targetStep: number) => {
    setError(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {};
      if (step === 1) {
        const expNum = Number(yearsExp);
        if (yearsExp.trim() === "" || !Number.isInteger(expNum) || expNum < 0 || expNum > 70) {
          setError("Enter years of experience as a whole number between 0 and 70.");
          setSaving(false);
          return;
        }
        payload.bio = bio.trim();
        payload.years_experience = expNum;
        if (photoKey) payload.photo_s3_key = photoKey;
      } else if (step === 2 && !isVerified) {
        payload.stream = stream;
        payload.subjects = selectedSubjectKeys.map((k) => {
          const [subject_id, level_id] = k.split("|");
          return { subject_id, level_id };
        });
      } else if (step === 3) {
        payload.teaching_mode = teachingMode;
        payload.class_type = classType;
        payload.service_area_ids = selectedAreas;
      }

      if (Object.keys(payload).length > 0) {
        const res = await fetch("/api/v1/tutor/profile", {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          setError(body?.message || "Failed to save step.");
          return;
        }
        if (typeof body?.profile_completeness === "number") {
          setServerCompleteness(body.profile_completeness);
        }
        if (step === 2 && !isVerified) {
          setSavedSubjectIds(Array.from(new Set(selectedSubjectKeys.map((k) => k.split("|")[0]))));
        }
        showToast(`Step ${step} saved.`);
      }
      setStep(targetStep);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save changes.");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitForVerification = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/v1/tutor/submit-for-verification", {
        method: "POST",
        credentials: "same-origin",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not submit profile for verification.");
        return;
      }
      setSubmittedStatus(body?.account_status || "UNDER_REVIEW");
      showToast(body?.message || "Profile submitted for Admin verification.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="4-Step Tutor Profile Wizard"
        description="Complete all 4 steps to submit your profile for review. Weights: Personal 25% · Academic 30% · Logistics 20% · Documents 25%."
        breadcrumbs={[
          { label: "Tutor Dashboard", href: "/tutor" },
          { label: "Profile Wizard" },
        ]}
        actions={
          <div className="gk-card px-4 py-2 text-center min-w-[100px]">
            <div className="text-xl font-extrabold text-[var(--brand)] tabular-nums">
              {serverCompleteness ?? computedCompleteness}%
            </div>
            <div className="text-[11px] font-semibold text-[var(--mid)]">
              Complete
            </div>
          </div>
        }
      />

      <div className="w-full h-2 rounded-full bg-[var(--border)] overflow-hidden" aria-hidden="true">
        <div
          className="h-full rounded-full bg-[var(--brand)] transition-all duration-300"
          style={{ width: `${Math.min(100, Math.max(0, serverCompleteness ?? computedCompleteness))}%` }}
        />
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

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
                  : "bg-[var(--white)] border-[var(--border)] text-[var(--dark3)]"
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

      {loading ? (
        <div className="gk-card p-8 text-center text-xs text-[var(--mid)]">
          Loading onboarding profile…
        </div>
      ) : submittedStatus ? (
        <div className="gk-card p-8 text-center space-y-3">
          <CheckCircle2 className="w-10 h-10 mx-auto text-[var(--green)]" />
          <h2 className="text-lg font-bold text-[var(--dark)]">
            {submittedStatus === "WAITLIST"
              ? "Placed on Local Waitlist"
              : "Submitted for Main Admin Verification!"}
          </h2>
          <p className="text-xs text-[var(--mid)] max-w-md mx-auto">
            Account status updated to <strong>{submittedStatus}</strong>. Uploaded documents are stored privately outside the public web root for review.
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
                <label htmlFor="wizard-bio" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Bio (Freely editable post-approval)
                </label>
                <textarea
                  id="wizard-bio"
                  className="gk-input min-h-[100px]"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Describe your qualifications, teaching style, and boards covered."
                />
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="wizard-years" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Years of Experience
                  </label>
                  <input
                    id="wizard-years"
                    className="gk-input"
                    type="number"
                    min={0}
                    max={70}
                    step={1}
                    value={yearsExp}
                    onChange={(e) => setYearsExp(e.target.value)}
                  />
                </div>
                <div>
                  <span className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Profile Photo (JPEG / PNG)
                  </span>
                  <label htmlFor="wizard-photo" className="gk-btn-outline w-full text-xs flex items-center justify-center gap-2 cursor-pointer focus-within:ring-2 focus-within:ring-[var(--brand)] focus-within:ring-offset-1">
                    <FileUp className="w-3.5 h-3.5" />
                    {uploading === "OTHER"
                      ? "Uploading…"
                      : photoKey
                      ? "Photo Uploaded (Replace)"
                      : "Upload Photo"}
                    <input
                      id="wizard-photo"
                      type="file"
                      accept="image/jpeg,image/png"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadDocument(file, "OTHER");
                        e.target.value = "";
                      }}
                    />
                  </label>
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
                <StatusBadge variant="amber">
                  {isVerified ? "Locked Post-Approval" : "Locks After Approval"}
                </StatusBadge>
              </div>
              <div>
                <label htmlFor="wizard-stream" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                  Stream
                </label>
                <select
                  id="wizard-stream"
                  className="gk-input"
                  value={stream}
                  disabled={isVerified}
                  onChange={(e) => setStream(e.target.value)}
                >
                  <option>Science</option>
                  <option>Commerce</option>
                  <option>Arts</option>
                  <option>General</option>
                </select>
              </div>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label htmlFor="wizard-subj-filter" className="text-xs font-semibold text-[var(--dark3)]">
                    Select Subjects (Max 20 · {selectedSubjectKeys.length} selected)
                  </label>
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="wizard-subj-filter"
                      className="gk-input gk-input-sm pl-8"
                      placeholder="Filter subjects…"
                      value={subjectFilter}
                      onChange={(e) => setSubjectFilter(e.target.value)}
                    />
                  </div>
                </div>
                {subjectOptions.length === 0 ? (
                  <div className="text-xs text-[var(--mid)]">
                    No active subjects available in database yet.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto pr-1">
                    {subjectOptions
                      .filter((opt) =>
                        !subjectFilter.trim() ||
                        opt.label.toLowerCase().includes(subjectFilter.trim().toLowerCase())
                      )
                      .map((opt) => {
                        const key = `${opt.subject_id}|${opt.level_id}`;
                        const active = selectedSubjectKeys.includes(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => toggleSubject(key)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                              active
                                ? "bg-[var(--brand-solid)] text-white border-[var(--brand-solid)]"
                                : "bg-[var(--white)] text-[var(--dark3)] border-[var(--border)] hover:border-[var(--brand)]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
              <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3.5 space-y-2">
                <div className="text-xs font-semibold text-[var(--dark3)]">
                  Missing a subject? Request it for Admin approval
                </div>
                <div className="grid sm:grid-cols-4 gap-2">
                  <input
                    aria-label="Requested subject name"
                    className="gk-input text-xs"
                    placeholder="e.g. Vedic Mathematics"
                    value={reqSubjName}
                    onChange={(e) => setReqSubjName(e.target.value)}
                  />
                  <select
                    aria-label="Class or level for requested subject"
                    className="gk-input text-xs"
                    value={reqSubjLevelId}
                    onChange={(e) => setReqSubjLevelId(e.target.value)}
                  >
                    <option value="">Select class / level (opt.)</option>
                    {Array.from(
                      new Map(
                        subjectOptions.map((o) => [
                          o.level_id,
                          o.label.split(" · ")[1] || o.level_id,
                        ])
                      ).entries()
                    ).map(([lvlId, lvlLabel]) => (
                      <option key={lvlId} value={lvlId}>
                        {lvlLabel}
                      </option>
                    ))}
                  </select>
                  <input
                    aria-label="Reason or board note for requested subject"
                    className="gk-input text-xs"
                    placeholder="Board / note (optional)"
                    value={reqSubjReason}
                    onChange={(e) => setReqSubjReason(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={reqSubjBusy || !reqSubjName.trim()}
                    onClick={() => void handleRequestSubject()}
                    className="gk-btn-outline text-xs disabled:opacity-50"
                  >
                    {reqSubjBusy ? "Submitting…" : "Request New Subject"}
                  </button>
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
                  <label htmlFor="wizard-teaching-mode" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Teaching Mode
                  </label>
                  <select
                    id="wizard-teaching-mode"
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
                  <label htmlFor="wizard-class-type" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                    Class Type
                  </label>
                  <select
                    id="wizard-class-type"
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
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label htmlFor="wizard-area-filter" className="text-xs font-semibold text-[var(--dark3)]">
                    Service Areas (Max 5 · Single-city constraint · {selectedAreas.length}/5)
                  </label>
                  <div className="relative w-full sm:w-56">
                    <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="wizard-area-filter"
                      className="gk-input gk-input-sm pl-8"
                      placeholder="Filter areas or city…"
                      value={areaFilter}
                      onChange={(e) => setAreaFilter(e.target.value)}
                    />
                  </div>
                </div>
                {areas.length === 0 ? (
                  <div className="text-xs text-[var(--mid)]">
                    No active localities available yet.
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto pr-1">
                    {areas
                      .filter((area) => {
                        const q = areaFilter.trim().toLowerCase();
                        return !q || area.name.toLowerCase().includes(q) || (area.city_name || "").toLowerCase().includes(q);
                      })
                      .map((area) => {
                        const active = selectedAreas.includes(area.id);
                        return (
                          <button
                            key={area.id}
                            type="button"
                            onClick={() => toggleArea(area.id)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                              active
                                ? "bg-[var(--brand-light)] text-[var(--brand)] border-[var(--brand)]"
                                : "bg-[var(--white)] text-[var(--dark3)] border-[var(--border)] hover:border-[var(--brand)]"
                            }`}
                          >
                            {area.name} ({area.city_name})
                          </button>
                        );
                      })}
                  </div>
                )}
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
                  Real JPEG, PNG, or PDF files are magic-byte verified and stored privately outside the public directory. Government ID documents route to the Staff Manual Redaction Queue before approval.
                </div>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div
                  className={`p-4 rounded-xl border text-left space-y-2 ${
                    docCounts.govId >= 1
                      ? "bg-[var(--green-light)]/60 border-[var(--green)]/30"
                      : "bg-[var(--surface)] border-[var(--border)]"
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--dark)]">
                    Government ID (5MB max)
                  </div>
                  <select
                    aria-label="Government ID type"
                    className="gk-input text-xs h-9"
                    value={govDocType}
                    onChange={(e) => setGovDocType(e.target.value as "VOTER_ID" | "PASSPORT" | "AADHAAR")}
                  >
                    <option value="VOTER_ID">Voter ID (Recommended)</option>
                    <option value="PASSPORT">Passport</option>
                    <option value="AADHAAR">Masked Aadhaar (hide first 8 digits)</option>
                  </select>
                  <label className="gk-btn-outline gk-btn-sm w-full cursor-pointer focus-within:ring-2 focus-within:ring-[var(--brand)] focus-within:ring-offset-1">
                    {uploading === govDocType
                      ? "Uploading…"
                      : docCounts.govId >= 1
                      ? `✓ ${docCounts.govId} uploaded (queued for safety review)`
                      : "Choose JPEG / PNG / PDF"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,application/pdf"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadDocument(f, govDocType);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <div className="text-[10px] text-[var(--mid)]">
                    If uploading Aadhaar, use a <strong>masked Aadhaar</strong> (only last 4 digits visible).
                  </div>
                </div>
                <label
                  htmlFor="wizard-edu-doc"
                  className={`p-4 rounded-xl border text-left space-y-1 cursor-pointer block focus-within:ring-2 focus-within:ring-[var(--brand)] focus-within:ring-offset-1 ${
                    docCounts.edu >= 1
                      ? "bg-[var(--green-light)]/60 border-[var(--green)]/30"
                      : "bg-[var(--surface)] border-[var(--border)]"
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--dark)]">
                    Educational Doc (10MB max)
                  </div>
                  <div className="text-[11px] text-[var(--mid)]">
                    {uploading === "DEGREE_CERTIFICATE"
                      ? "Uploading…"
                      : isVerified
                      ? "Locked post-approval (use Update Request)"
                      : docCounts.edu >= 1
                      ? `✓ ${docCounts.edu} uploaded`
                      : "Degree / Marksheet (JPEG/PNG/PDF)"}
                  </div>
                  <input
                    id="wizard-edu-doc"
                    type="file"
                    disabled={isVerified}
                    accept="image/jpeg,image/png,application/pdf"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadDocument(f, "DEGREE_CERTIFICATE");
                      e.target.value = "";
                    }}
                  />
                </label>
                <div
                  className={`p-4 rounded-xl border text-left space-y-2 ${
                    docCounts.hasPerSubjectProof
                      ? "bg-[var(--green-light)]/60 border-[var(--green)]/30"
                      : "bg-[var(--surface)] border-[var(--border)]"
                  }`}
                >
                  <div className="text-xs font-bold text-[var(--dark)]">
                    Subject Qualification
                  </div>
                  <div className="text-[11px] text-[var(--mid)]">
                    {uploading === "SUBJECT_QUALIFICATION"
                      ? "Uploading…"
                      : `${docCounts.subj} / ${docCounts.selectedSubjectCount || 1} uploaded (${docCounts.coveredByMap} linked to specific subject)`}
                  </div>
                  {selectedSubjectKeys.length > 0 && (
                    <select
                      aria-label="Subject for qualification proof"
                      className="gk-input text-xs h-9"
                      value={qualSubjectId}
                      onChange={(e) => setQualSubjectId(e.target.value)}
                    >
                      <option value="">Link to specific subject (recommended)</option>
                      {Array.from(
                        new Map(
                          selectedSubjectKeys
                            .map((k) => k.split("|")[0])
                            .map((sid) => [
                              sid,
                              subjectOptions.find((o) => o.subject_id === sid)?.label.split(" · ")[0] || sid,
                            ])
                        ).entries()
                      ).map(([sid, label]) => {
                        const isSaved = savedSubjectIds.includes(sid);
                        return (
                          <option key={sid} value={sid} disabled={!isSaved}>
                            {isSaved ? label : `${label} (Save Step 2 first)`}
                          </option>
                        );
                      })}
                    </select>
                  )}
                  <label htmlFor="wizard-subj-doc" className="gk-btn-outline gk-btn-sm w-full cursor-pointer focus-within:ring-2 focus-within:ring-[var(--brand)] focus-within:ring-offset-1">
                    Choose JPEG / PNG / PDF
                    <input
                      id="wizard-subj-doc"
                      type="file"
                      accept="image/jpeg,image/png,application/pdf"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadDocument(f, "SUBJECT_QUALIFICATION");
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              </div>
              {docs.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <div className="text-xs font-semibold text-[var(--dark3)]">Uploaded Documents</div>
                  {docs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between text-xs border border-[var(--border)] rounded-lg px-3 py-2"
                    >
                      <span>
                        <strong>{doc.doc_type}</strong> · {doc.original_name}
                      </span>
                      <StatusBadge variant={doc.status === "MANUAL_REDACTION_REQUIRED" ? "amber" : "green"}>
                        {humanizeStatus(doc.status)}
                      </StatusBadge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-between pt-3 border-t border-[var(--border)]">
            <button
              type="button"
              disabled={step === 1 || saving}
              onClick={() => setStep((s) => s - 1)}
              className="gk-btn-outline text-xs disabled:opacity-40"
            >
              Previous
            </button>
            {step < 4 ? (
              <button
                type="button"
                disabled={saving}
                onClick={() => saveStep(step + 1)}
                className="gk-btn-primary text-xs"
              >
                {saving ? "Saving…" : "Save & Next Step"}
              </button>
            ) : (
              <div className="flex flex-col items-end gap-1">
                {computedCompleteness === 100 && (serverCompleteness ?? 0) < 100 && (
                  <span className="text-[11px] text-[var(--amber)] font-medium">
                    Save any edited steps first so the server reaches 100%.
                  </span>
                )}
                <button
                  type="button"
                  disabled={saving || (serverCompleteness ?? 0) < 100}
                  onClick={handleSubmitForVerification}
                  className="gk-btn-primary text-xs disabled:opacity-50"
                >
                  {saving
                    ? "Submitting…"
                    : `Submit for Verification (${serverCompleteness ?? computedCompleteness}%)`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
