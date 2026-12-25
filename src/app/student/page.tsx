"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Plus, ShieldAlert } from "lucide-react";
import { MOCK_LEADS } from "@/lib/mock-data";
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

export default function StudentPortalPage() {
  const { showToast } = useRole();
  const [reqOpen, setReqOpen] = useState(false);
  const [complaintLeadId, setComplaintLeadId] = useState<string | null>(null);
  const [complaintText, setComplaintText] = useState("");

  const myLeads = MOCK_LEADS.slice(0, 4);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">
            Student Portal
          </h1>
          <p className="text-sm text-[var(--mid)]">
            Track your active tuition requirements across the 6-stage lifecycle pipeline.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/search" className="gk-btn-outline text-xs">
            Browse Tutors
          </Link>
          <button
            type="button"
            onClick={() => setReqOpen(true)}
            className="gk-btn-primary text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            New Requirement
          </button>
        </div>
      </div>

      {/* Saved Profile Summary */}
      <div className="gk-card p-4 flex flex-wrap items-center justify-between gap-3 bg-[var(--surface)]">
        <div className="text-xs space-y-0.5">
          <div className="font-bold text-[var(--dark)]">
            Saved Student Profile: Aarav Mehta
          </div>
          <div className="text-[var(--mid)]">
            Preferred Area: Dharampeth, Nagpur · OTP Session: 24h window · Max 3 leads/hour
          </div>
        </div>
        <StatusBadge variant="green">Active</StatusBadge>
      </div>

      {/* Lead Cards */}
      <div className="space-y-4">
        {myLeads.map((lead) => {
          const currentIdx = STAGES.indexOf(lead.status);
          const canComplain =
            lead.status === "ACCEPTED" ||
            lead.status === "DEMO_SCHEDULED" ||
            lead.status === "CLOSED";
          return (
            <div key={lead.id} className="gk-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-[var(--dark)]">
                      {lead.subject_name} · {lead.level_name}
                    </span>
                    <StatusBadge variant={leadStatusVariant(lead.status)}>
                      {lead.status.replace("_", " ")}
                    </StatusBadge>
                  </div>
                  <div className="text-xs text-[var(--mid)] mt-1">
                    {lead.area_name}, {lead.city_name} · {lead.preferred_mode} ·{" "}
                    {lead.preferred_timing} · ₹{lead.budget_min}–₹{lead.budget_max}/mo
                  </div>
                </div>
                <div className="text-right text-xs">
                  <div className="text-[var(--mid)]">Matched Tutor</div>
                  <div className="font-bold text-[var(--dark)]">
                    {lead.assigned_tutor_name ?? "Matching in progress…"}
                  </div>
                </div>
              </div>

              {/* Pipeline Stepper */}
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
                      {stage.replace("_", " ")}
                    </div>
                  );
                })}
              </div>

              {canComplain && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setComplaintLeadId(lead.id)}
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

      {/* Complaint Modal */}
      {complaintLeadId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="complaint-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="gk-card w-full max-w-md p-5 space-y-3">
            <h2 id="complaint-modal-title" className="text-base font-bold text-[var(--dark)]">
              File a Complaint ({complaintLeadId})
            </h2>
            <p className="text-xs text-[var(--mid)]">
              Available only after a lead is Accepted or Closed. Complaints feed into the Main Admin Trust &amp; Safety queue (§14).
            </p>
            <textarea
              className="gk-input min-h-[90px]"
              placeholder="Describe the issue..."
              value={complaintText}
              onChange={(e) => setComplaintText(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComplaintLeadId(null)}
                className="gk-btn-outline text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!complaintText.trim()}
                onClick={async () => {
                  await fetch("/api/v1/complaints", {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      against_tutor_id: complaintLeadId,
                      lead_id: complaintLeadId,
                      description: complaintText,
                    }),
                  }).catch(() => {});
                  showToast("Complaint submitted to Trust & Safety queue");
                  setComplaintText("");
                  setComplaintLeadId(null);
                }}
                className="gk-btn-primary text-xs"
              >
                Submit Complaint
              </button>
            </div>
          </div>
        </div>
      )}

      <RequirementModal open={reqOpen} onClose={() => setReqOpen(false)} />
    </div>
  );
}
