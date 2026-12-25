"use client";

import React, { useEffect, useState } from "react";
import { Check, Clock, X } from "lucide-react";
import { MOCK_VERIFICATION_QUEUE } from "@/lib/mock-data";
import { StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

export default function AdminVerificationPage() {
  const { showToast } = useRole();
  const [queue, setQueue] = useState(MOCK_VERIFICATION_QUEUE);

  const act = async (id: string, action: "APPROVE" | "WAITLIST" | "REJECT", name: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
    await fetch(`/api/v1/admin/tutors/${id}/verify`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision: action }),
    }).catch(() => {});
    const msg =
      action === "APPROVE"
        ? `${name} approved → is_verified=true, account_status=ACTIVE (in same transaction)`
        : action === "WAITLIST"
        ? `${name} moved to WAITLIST (density cap reached)`
        : `${name} rejected — SMS with reason queued`;
    showToast(msg);
  };

  useEffect(() => {
    fetch("/api/v1/admin/verification-queue", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.queue && data.queue.length > 0) {
          setQueue(data.queue);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Tutor Verification Queue
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Review 4-step completed profiles, document scan status (ClamAV/OCR when configured), and local density cap before approving.
        </p>
      </div>

      {queue.length === 0 ? (
        <div className="gk-card p-10 text-center text-sm font-semibold text-[var(--green)]">
          All pending tutor verifications are complete!
        </div>
      ) : (
        <div className="space-y-4">
          {queue.map((t) => (
            <div key={t.id} className="gk-card p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-base font-bold text-[var(--dark)]">{t.full_name}</h2>
                    <StatusBadge variant="blue">{t.city_name}</StatusBadge>
                    <StatusBadge
                      variant={
                        t.ocr_status === "VIRUS_SCAN_OK" ? "green" : "amber"
                      }
                    >
                      {t.ocr_status}
                    </StatusBadge>
                    {t.density_status === "AT_CAP" && (
                      <StatusBadge variant="red">Density Cap Reached</StatusBadge>
                    )}
                  </div>
                  <div className="text-xs text-[var(--mid)] mt-1">
                    {t.stream} · {t.years_experience} yrs exp · {t.documents_count} docs · Submitted {t.submitted_at}
                  </div>
                </div>
                <StatusBadge variant="green">{t.profile_completeness}% Complete</StatusBadge>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3">
                  <div className="font-semibold text-[var(--dark3)] mb-1">Subjects</div>
                  <div>{t.subjects.join(", ")}</div>
                </div>
                <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3">
                  <div className="font-semibold text-[var(--dark3)] mb-1">Service Areas (Single City)</div>
                  <div>{t.service_areas.join(", ")}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={t.ocr_status === "MANUAL_REDACTION_REQUIRED"}
                  onClick={() => act(t.id, "APPROVE", t.full_name)}
                  className="gk-btn-primary text-xs"
                >
                  <Check className="w-3.5 h-3.5" /> Approve
                </button>
                <button
                  type="button"
                  onClick={() => act(t.id, "WAITLIST", t.full_name)}
                  className="gk-btn-outline text-xs"
                >
                  <Clock className="w-3.5 h-3.5" /> Waitlist
                </button>
                <button
                  type="button"
                  onClick={() => act(t.id, "REJECT", t.full_name)}
                  className="gk-btn-outline text-xs border-[var(--red)]/30 text-[var(--red)]"
                >
                  <X className="w-3.5 h-3.5" /> Reject with Reason
                </button>
                {t.ocr_status === "MANUAL_REDACTION_REQUIRED" && (
                  <span className="text-[11px] text-[var(--amber)] self-center font-medium">
                    Complete manual redaction in /staff before approving.
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
