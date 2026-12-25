"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, ShieldAlert } from "lucide-react";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { RequirementModal } from "@/components/RequirementModal";
import { useRole } from "@/lib/role-context";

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
      const [profRes, leadsRes] = await Promise.all([
        fetch("/api/v1/students/profile", { credentials: "same-origin" }),
        fetch("/api/v1/leads", { credentials: "same-origin" }),
      ]);
      if (profRes.ok) {
        const prof = (await profRes.json()) as { full_name?: string | null } | null;
        setProfileName(prof?.full_name ?? null);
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

      <div className="gk-card p-4 flex flex-wrap items-center justify-between gap-3 bg-[var(--surface)]">
        <div className="text-xs space-y-0.5">
          <div className="font-bold text-[var(--dark)]">
            {profileName ? `Student Profile: ${profileName}` : "Student Account"}
          </div>
          <div className="text-[var(--mid)]">
            24-hour verified session · Max 3 requirements per hour
          </div>
        </div>
        <StatusBadge variant="green">Active</StatusBadge>
      </div>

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
              (lead.status === "ACCEPTED" || lead.status === "DEMO_SCHEDULED" || lead.status === "CLOSED");
            return (
              <div key={lead.id} className="gk-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--dark)]">
                        {lead.subject_name} · {lead.level_name}
                      </span>
                      <StatusBadge variant={leadStatusVariant(lead.status as never)}>
                        {lead.status.replace(/_/g, " ")}
                      </StatusBadge>
                    </div>
                    <div className="text-xs text-[var(--mid)] mt-1">
                      {lead.area_name}, {lead.city_name}
                      {lead.preferred_mode ? ` · ${lead.preferred_mode}` : ""}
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

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {STAGES.map((stage, idx) => {
                    const done = idx <= currentIdx && currentIdx >= 0;
                    return (
                      <div
                        key={stage}
                        className={`rounded-md px-2 py-1.5 text-center text-[10px] font-semibold border ${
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
            <h2 id="complaint-modal-title" className="text-base font-bold text-[var(--dark)]">
              File a Complaint
            </h2>
            <p className="text-xs text-[var(--mid)]">
              Report issues after a request has been accepted or closed. Never include raw Aadhaar numbers.
            </p>
            <select
              className="gk-input text-xs"
              value={complaintCategory}
              onChange={(e) => setComplaintCategory(e.target.value)}
            >
              <option value="NO_RESPONSE">No response after acceptance</option>
              <option value="NO_SHOW">No-show for demo class</option>
              <option value="PRICING">Pricing dispute</option>
              <option value="MISREPRESENTATION">Misrepresented qualifications</option>
              <option value="MISCONDUCT">Misconduct</option>
              <option value="OTHER">Other</option>
            </select>
            <textarea
              className="gk-input min-h-[90px]"
              placeholder="Describe the issue..."
              value={complaintText}
              onChange={(e) => setComplaintText(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComplaintTarget(null)}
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

      <RequirementModal
        open={reqOpen}
        onClose={() => {
          setReqOpen(false);
          void loadData();
        }}
      />
    </div>
  );
}
