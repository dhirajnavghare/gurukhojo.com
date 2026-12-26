"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Save, ShieldAlert, X } from "lucide-react";
import { fetchSearchData } from "@/lib/api";
import { AutocompleteSelect, type AutocompleteOption } from "@/components/AutocompleteSelect";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { RequirementModal } from "@/components/RequirementModal";
import { PasswordSecurityCard } from "@/components/PasswordSecurityCard";
import { useRole } from "@/lib/role-context";
import { formatTeachingMode, type AreaPublic } from "@/lib/types";

const COMPLAINT_CATEGORY_OPTIONS: AutocompleteOption[] = [
  { value: "NO_RESPONSE", label: "No response after acceptance" },
  { value: "NO_SHOW", label: "No-show for demo class" },
  { value: "PRICING", label: "Pricing dispute" },
  { value: "MISREPRESENTATION", label: "Misrepresented qualifications" },
  { value: "MISCONDUCT", label: "Misconduct" },
  { value: "OTHER", label: "Other" },
];

const STAGES = [
  "UNASSIGNED",
  "ASSIGNED",
  "ACCEPTED",
  "DEMO_SCHEDULED",
  "CONVERTED",
  "CLOSED",
];

interface StudentLeadRow {
  id: string;
  status: string;
  accepted_tutor_id: string | null;
  subject_name: string;
  level_name: string;
  area_name: string;
  city_name: string;
  preferred_mode: string | null;
  preferred_timing: string | null;
  budget_min: number | null;
  budget_max: number | null;
  assigned_tutor_name: string | null;
  created_at: string;
}

export default function StudentPortalPage() {
  const { showToast } = useRole();
  const [reqOpen, setReqOpen] = useState(false);
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profileCityId, setProfileCityId] = useState<string>("");
  const [profileAreaId, setProfileAreaId] = useState<string>("");
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [leads, setLeads] = useState<StudentLeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [complaintTarget, setComplaintTarget] = useState<{ leadId: string; tutorId: string } | null>(null);
  const [complaintCategory, setComplaintCategory] = useState("NO_RESPONSE");
  const [complaintText, setComplaintText] = useState("");
  const [submittingComplaint, setSubmittingComplaint] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, leadsRes, searchRes] = await Promise.all([
        fetch("/api/v1/students/profile", { credentials: "same-origin" }),
        fetch("/api/v1/leads", { credentials: "same-origin" }),
        fetchSearchData().catch(() => ({ data: { areas: [] as AreaPublic[], categories: [] } })),
      ]);
      setAreas(searchRes.data.areas);
      if (profRes.ok) {
        const prof = (await profRes.json()) as { full_name?: string | null; area_id?: string | null } | null;
        setProfileName(prof?.full_name ?? null);
        const savedAreaId = prof?.area_id ?? "";
        setProfileAreaId(savedAreaId);
        if (savedAreaId) {
          const hit = searchRes.data.areas.find((a) => a.id === savedAreaId);
          if (hit?.city_id) setProfileCityId(hit.city_id);
        }
      } else {
        const errData = (await profRes.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not load your saved student profile.");
      }
      if (!leadsRes.ok) {
        const errData = (await leadsRes.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not load your submitted requirements.");
        setLeads([]);
      } else {
        const data = (await leadsRes.json()) as { leads?: StudentLeadRow[] };
        setLeads(Array.isArray(data.leads) ? data.leads : []);
      }
    } catch {
      setError("Network error while loading your requirements.");
      setLeads([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!complaintTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setComplaintTarget(null);
        setComplaintText("");
        setComplaintCategory("NO_RESPONSE");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [complaintTarget]);

  const cityOptions = useMemo<AutocompleteOption[]>(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const a of areas) {
      const name = a.city_name || "City";
      const prev = map.get(a.city_id);
      if (prev) prev.count += 1;
      else map.set(a.city_id, { name, count: 1 });
    }
    return Array.from(map.entries())
      .map(([id, info]) => ({
        value: id,
        label: info.name,
        subtitle: `${info.count} ${info.count === 1 ? "area" : "areas"}`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas]);

  const cityAreaOptions = useMemo<AutocompleteOption[]>(() => {
    if (!profileCityId) return [];
    return areas
      .filter((a) => a.city_id === profileCityId)
      .map((a) => ({ value: a.id, label: a.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [areas, profileCityId]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch("/api/v1/students/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: profileName?.trim() || null,
          area_id: profileAreaId || null,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        showToast(errData.message || "Could not save profile.");
        return;
      }
      showToast("Saved profile — future requirements pre-fill automatically.");
    } catch {
      showToast("Network error saving profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubmitComplaint = async () => {
    if (!complaintTarget || !complaintText.trim()) return;
    setSubmittingComplaint(true);
    try {
      const res = await fetch("/api/v1/complaints", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          against_tutor_id: complaintTarget.tutorId,
          lead_id: complaintTarget.leadId,
          category: complaintCategory,
          description: complaintText.trim(),
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        showToast(errData.message || "Failed to submit complaint.");
        return;
      }
      showToast("Complaint submitted for review.");
      setComplaintText("");
      setComplaintTarget(null);
    } catch {
      showToast("Network error while submitting complaint.");
    } finally {
      setSubmittingComplaint(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">Student Portal</h1>
          <p className="text-sm text-[var(--mid)]">
            Track your active tuition requirements across each lifecycle stage.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/search" className="gk-btn-outline text-xs">
            Browse Tutors
          </Link>
          <button type="button" onClick={() => setReqOpen(true)} className="gk-btn-primary text-xs">
            <Plus className="w-3.5 h-3.5" />
            New Requirement
          </button>
        </div>
      </div>

      <form onSubmit={handleSaveProfile} className="gk-card p-4 bg-[var(--surface)] grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
        <div>
          <label htmlFor="student-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Saved Name</label>
          <input
            id="student-name"
            className="gk-input"
            value={profileName ?? ""}
            onChange={(e) => setProfileName(e.target.value)}
            placeholder="Your full name"
          />
        </div>
        <div>
          <label htmlFor="student-city" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Saved City</label>
          <AutocompleteSelect
            id="student-city"
            ariaLabel="Saved City"
            value={profileCityId}
            options={cityOptions}
            placeholder="Select city..."
            emptyText="No active cities"
            onChange={(val) => {
              setProfileCityId(val);
              setProfileAreaId("");
            }}
          />
        </div>
        <div>
          <label htmlFor="student-area" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Saved Area / Locality</label>
          <AutocompleteSelect
            id="student-area"
            ariaLabel="Saved Area or Locality"
            disabled={!profileCityId}
            value={profileAreaId}
            options={cityAreaOptions}
            placeholder={profileCityId ? "Select area..." : "Select a city first"}
            emptyText="No areas found in this city"
            onChange={(val) => setProfileAreaId(val)}
          />
        </div>
        <button type="submit" disabled={savingProfile} className="gk-btn-outline text-xs">
          <Save className="w-3.5 h-3.5" /> {savingProfile ? "Saving…" : "Save Profile"}
        </button>
      </form>

      {error && (
        <div role="alert" className="rounded-xl bg-[var(--red-light)] border border-[var(--red)]/25 px-4 py-3 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      {loading ? (
        <div className="gk-card p-8 text-center text-xs text-[var(--mid)]">Loading your requirements…</div>
      ) : leads.length === 0 ? (
        <div className="gk-card p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-[var(--dark)]">No requirements submitted yet.</p>
          <p className="text-xs text-[var(--mid)]">Browse tutors anonymously or post a new requirement to get matched.</p>
          <button type="button" onClick={() => setReqOpen(true)} className="gk-btn-primary text-xs">
            <Plus className="w-3.5 h-3.5" /> Post Your First Requirement
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {leads.map((lead) => {
            const currentIdx = STAGES.indexOf(lead.status);
            const canComplain =
              Boolean(lead.accepted_tutor_id) &&
              (lead.status === "ACCEPTED" ||
                lead.status === "DEMO_SCHEDULED" ||
                lead.status === "CONVERTED" ||
                lead.status === "CLOSED");
            return (
              <div key={lead.id} className="gk-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--dark)]">
                        {lead.subject_name} · {lead.level_name}
                      </span>
                      <StatusBadge variant={leadStatusVariant(lead.status)}>
                        {lead.status.replace(/_/g, " ")}
                      </StatusBadge>
                    </div>
                    <div className="text-xs text-[var(--mid)] mt-1">
                      {lead.area_name}, {lead.city_name}
                      {lead.preferred_mode ? ` · ${formatTeachingMode(lead.preferred_mode)}` : ""}
                      {lead.preferred_timing ? ` · ${lead.preferred_timing}` : ""}
                      {lead.budget_min !== null && lead.budget_max !== null
                        ? ` · ₹${lead.budget_min}–₹${lead.budget_max}/mo`
                        : ""}
                    </div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="text-[var(--mid)]">Matched Tutor</div>
                    <div className="font-bold text-[var(--dark)]">
                      {lead.assigned_tutor_name ?? "Matching in progress…"}
                    </div>
                  </div>
                </div>

                {lead.status === "EXPIRED_SLA" ? (
                  <div className="rounded-md bg-[var(--amber-light)] border border-[var(--amber)]/25 px-3 py-2 text-xs text-[var(--dark3)]">
                    This request reached its matching window limit without a tutor acceptance. Post a new requirement to try again.
                  </div>
                ) : (
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {STAGES.map((stage, idx) => {
                    const done = idx <= currentIdx && currentIdx >= 0;
                    return (
                      <div
                        key={stage}
                        className={`rounded-md px-2 py-1.5 text-center text-[11px] font-semibold border ${
                          stage === lead.status
                            ? "bg-[var(--brand)] text-white border-[var(--brand)]"
                            : done
                            ? "bg-[var(--green-light)] text-[var(--green)] border-[var(--green)]/20"
                            : "bg-[var(--surface)] text-[var(--muted)] border-[var(--border)]"
                        }`}
                      >
                        {stage.replace(/_/g, " ")}
                      </div>
                    );
                  })}
                </div>
                )}

                {canComplain && lead.accepted_tutor_id && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setComplaintTarget({ leadId: lead.id, tutorId: lead.accepted_tutor_id! })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--red)] hover:underline cursor-pointer"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      File a Complaint
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {complaintTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="complaint-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="gk-card w-full max-w-md p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h2 id="complaint-modal-title" className="text-base font-bold text-[var(--dark)]">
                File a Complaint
              </h2>
              <button
                type="button"
                aria-label="Close complaint modal"
                onClick={() => {
                  setComplaintTarget(null);
                  setComplaintText("");
                  setComplaintCategory("NO_RESPONSE");
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--surface2)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--mid)]">
              Report issues after a request has been accepted or closed. Never include raw Aadhaar numbers.
            </p>
            <div>
              <label htmlFor="complaint-category" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Category
              </label>
              <AutocompleteSelect
                id="complaint-category"
                ariaLabel="Complaint category"
                value={complaintCategory}
                options={COMPLAINT_CATEGORY_OPTIONS}
                placeholder="Select reason..."
                onChange={(val) => setComplaintCategory(val || "NO_RESPONSE")}
              />
            </div>
            <div>
              <label htmlFor="complaint-description" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Description
              </label>
              <textarea
                id="complaint-description"
                className="gk-input min-h-[90px]"
                placeholder="Describe the issue..."
                value={complaintText}
                onChange={(e) => setComplaintText(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setComplaintTarget(null);
                  setComplaintText("");
                  setComplaintCategory("NO_RESPONSE");
                }}
                className="gk-btn-outline text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!complaintText.trim() || submittingComplaint}
                onClick={() => void handleSubmitComplaint()}
                className="gk-btn-primary text-xs"
              >
                {submittingComplaint ? "Submitting…" : "Submit Complaint"}
              </button>
            </div>
          </div>
        </div>
      )}

      <PasswordSecurityCard />

      <RequirementModal
        open={reqOpen}
        onClose={() => {
          setReqOpen(false);
          void loadData();
        }}
        defaultCityId={profileCityId}
        defaultAreaId={profileAreaId}
      />
    </div>
  );
}
