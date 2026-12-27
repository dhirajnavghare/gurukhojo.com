"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Clock, Download, X } from "lucide-react";
import { humanizeStatus, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { useRole } from "@/lib/role-context";

interface VerificationDocItem {
  id: string;
  doc_type: string;
  original_name: string;
  status: string;
  subject_id: string | null;
}

interface VerificationQueueItem {
  id: string;
  full_name: string;
  account_status: string;
  stream: string | null;
  years_experience: number | null;
  profile_completeness: number;
  city_name: string | null;
  submitted_at: string;
  documents_count?: number;
  documents?: VerificationDocItem[];
  ocr_status?: string;
  subjects?: string[];
  service_areas?: string[];
}

export default function AdminVerificationPage() {
  const { role, showToast } = useRole();
  const isMainAdmin = role === "MAIN_ADMIN";
  const [queue, setQueue] = useState<VerificationQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/verification-queue", {
        credentials: "same-origin",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Unable to load verification queue.");
        return;
      }
      setQueue(Array.isArray(body?.queue) ? body.queue : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const act = async (
    id: string,
    action: "APPROVE" | "WAITLIST" | "REJECT",
    name: string
  ) => {
    const trimmedReason = reasons[id]?.trim() || "";
    if (action === "REJECT" && !trimmedReason) {
      setError("Enter a rejection reason before rejecting a tutor profile.");
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/tutors/${encodeURIComponent(id)}/verify`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: action,
          reason: trimmedReason || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || `Failed to ${action.toLowerCase()} tutor.`);
        return;
      }
      const finalDecision = body?.decision || action;
      setQueue((prev) => prev.filter((item) => item.id !== id));
      showToast(`${name} updated to ${finalDecision}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tutor Verification Queue"
        description="Review completed onboarding profiles, ID masking status, and local density caps before approving."
        breadcrumbs={[
          { label: "Admin Dashboard", href: "/admin" },
          { label: "Verification Queue" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      {loading ? (
        <div className="gk-card p-10 text-center text-xs text-[var(--mid)]">
          Loading verification queue…
        </div>
      ) : queue.length === 0 ? (
        <EmptyState
          tone="success"
          icon={<Check className="w-5 h-5" />}
          title="Verification queue is clear"
          description="No tutors are waiting for profile approval right now."
        />
      ) : (
        <div className="space-y-4">
          {queue.map((t) => {
            const subjects = Array.isArray(t.subjects) ? t.subjects : [];
            const areas = Array.isArray(t.service_areas) ? t.service_areas : [];
            const needsRedaction = t.ocr_status === "MANUAL_REDACTION_REQUIRED";
            const incomplete = Number(t.profile_completeness) < 100;
            return (
              <div key={t.id} className="gk-card p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-base font-bold text-[var(--dark)]">{t.full_name}</h2>
                      <StatusBadge variant={t.account_status === "WAITLIST" ? "purple" : "gray"}>
                        {humanizeStatus(t.account_status)}
                      </StatusBadge>
                      {t.city_name && <StatusBadge variant="blue">{t.city_name}</StatusBadge>}
                      <StatusBadge variant={needsRedaction ? "amber" : t.ocr_status ? "green" : "gray"}>
                        {t.ocr_status ? humanizeStatus(t.ocr_status) : "Pending Review"}
                      </StatusBadge>
                    </div>
                    <div className="text-xs text-[var(--mid)] mt-1">
                      {t.stream || "—"} · {t.years_experience ?? 0} yrs exp · {t.documents_count ?? 0} docs · Updated {String(t.submitted_at).slice(0, 10)}
                    </div>
                  </div>
                  <StatusBadge variant="green">{t.profile_completeness}% Complete</StatusBadge>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3">
                    <div className="font-semibold text-[var(--dark3)] mb-1">Subjects</div>
                    <div>{subjects.length > 0 ? subjects.join(", ") : "None listed"}</div>
                  </div>
                  <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3">
                    <div className="font-semibold text-[var(--dark3)] mb-1">Service Areas (Single City)</div>
                    <div>{areas.length > 0 ? areas.join(", ") : "None listed"}</div>
                  </div>
                </div>

                {Array.isArray(t.documents) && t.documents.length > 0 && (
                  <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2">
                    <div className="text-xs font-semibold text-[var(--dark3)]">
                      Uploaded ID &amp; Educational Documents
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {t.documents.map((doc) => (
                        <a
                          key={doc.id}
                          href={`/api/v1/tutor/documents/${encodeURIComponent(doc.id)}/download`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--white)] px-2.5 py-1.5 text-xs font-medium text-[var(--dark)] hover:border-[var(--brand)] hover:text-[var(--brand)]"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{doc.doc_type.replace(/_/g, " ")}: {doc.original_name}</span>
                          <StatusBadge variant={doc.status === "MANUAL_REDACTION_REQUIRED" ? "amber" : "green"}>
                            {humanizeStatus(doc.status)}
                          </StatusBadge>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <input
                  aria-label={`Review or rejection note for ${t.full_name}`}
                  className="gk-input text-xs"
                  placeholder="Note (mandatory when rejecting)"
                  value={reasons[t.id] || ""}
                  onChange={(e) => setReasons((prev) => ({ ...prev, [t.id]: e.target.value }))}
                />

                <div className="flex flex-wrap gap-2 pt-1">
                  {isMainAdmin ? (
                    <>
                      <button
                        type="button"
                        disabled={needsRedaction || incomplete || busyId === t.id}
                        onClick={() => act(t.id, "APPROVE", t.full_name)}
                        className="gk-btn-primary text-xs disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => {
                          if (window.confirm(`Move "${t.full_name}" to Waitlist?`)) {
                            void act(t.id, "WAITLIST", t.full_name);
                          }
                        }}
                        className="gk-btn-outline text-xs"
                      >
                        <Clock className="w-3.5 h-3.5" /> Waitlist
                      </button>
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => act(t.id, "REJECT", t.full_name)}
                        className="gk-btn-outline text-xs border-[var(--red)]/30 text-[var(--red)]"
                      >
                        <X className="w-3.5 h-3.5" /> Reject with Reason
                      </button>
                    </>
                  ) : (
                    <span className="text-[11px] font-semibold text-[var(--mid)] self-center">
                      View only — Main Admin makes the final Approve / Waitlist / Reject decision.
                    </span>
                  )}
                  {needsRedaction && (
                    <span className="text-[11px] text-[var(--amber)] self-center font-medium">
                      Complete manual redaction in /staff before approving.
                    </span>
                  )}
                  {!needsRedaction && incomplete && (
                    <span className="text-[11px] text-[var(--amber)] self-center font-medium">
                      Profile completeness must be 100% before approving.
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
