"use client";

import React, { useEffect, useState } from "react";
import { Lock, XCircle } from "lucide-react";
import { MOCK_REDACTION_QUEUE } from "@/lib/mock-data";
import { KpiCard } from "@/components/KpiCard";
import { StatusBadge } from "@/components/StatusBadge";
import { RedactionCanvas } from "@/components/RedactionCanvas";
import { useRole } from "@/lib/role-context";

export default function StaffRedactionPage() {
  const { showToast } = useRole();
  const [queue, setQueue] = useState(MOCK_REDACTION_QUEUE);
  const [selectedId, setSelectedId] = useState<string>(MOCK_REDACTION_QUEUE[0].id);

  const activeDoc = queue.find((q) => q.id === selectedId) ?? queue[0] ?? null;

  useEffect(() => {
    fetch("/api/v1/staff/redaction-queue", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.documents && data.documents.length > 0) {
          setQueue(data.documents);
          setSelectedId(data.documents[0].id);
        }
      })
      .catch(() => {});
  }, []);

  const handleApproveRedaction = async (docId: string, boxCount: number) => {
    setQueue((prev) => prev.filter((d) => d.id !== docId));
    await fetch(`/api/v1/staff/documents/${docId}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve" }),
    }).catch(() => {});
    showToast(`Applied ${boxCount} redaction mask(s) — moved to permanent private S3 & set status=PENDING.`);
  };

  const handleReject = async (docId: string) => {
    setQueue((prev) => prev.filter((d) => d.id !== docId));
    await fetch(`/api/v1/staff/documents/${docId}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reject" }),
    }).catch(() => {});
    showToast("Document rejected; tutor notified to re-upload.");
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Staff Dashboard &amp; Manual Redaction Queue
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Documents where OCR Aadhaar masking confidence &lt; 90% are held in staging (<code>MANUAL_REDACTION_REQUIRED</code>). Locking uses <code>redaction_locked_by</code> (10-min timeout).
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Redaction Queue" value={queue.length} sub="OCR < 90%" tone="amber" />
        <KpiCard label="Pending Reviews" value={12} tone="brand" />
        <KpiCard label="Open Complaints" value={7} tone="red" />
        <KpiCard label="Virus Scan" value="Optional" sub="Uses ClamAV if configured" tone="green" />
      </div>

      <div className="grid lg:grid-cols-5 gap-4">
        <div className="lg:col-span-2 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--mid)]">
            Staged Documents ({queue.length})
          </div>
          {queue.length === 0 ? (
            <div className="gk-card p-6 text-center text-xs text-[var(--green)] font-semibold">
              Redaction queue is clear!
            </div>
          ) : (
            queue.map((item) => {
              const selected = activeDoc?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full text-left gk-card p-4 space-y-1.5 transition-colors cursor-pointer ${
                    selected ? "border-[var(--brand)] ring-2 ring-[var(--brand)]/15" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--dark)]">
                      {item.tutor_name}
                    </span>
                    <StatusBadge variant="amber">OCR {item.ocr_confidence}%</StatusBadge>
                  </div>
                  <div className="text-xs font-mono text-[var(--mid)]">
                    {item.original_name} ({item.doc_type})
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--mid)]">
                    <span>{item.uploaded_at}</span>
                    {item.locked_by ? (
                      <span className="inline-flex items-center gap-1 text-[var(--amber)] font-semibold">
                        <Lock className="w-3 h-3" /> {item.locked_by} ({item.lock_expires_in_min}m)
                      </span>
                    ) : (
                      <span className="text-[var(--green)] font-semibold">Unlocked</span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-3">
          {activeDoc ? (
            <div className="gk-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[var(--dark)]">
                    Redact: {activeDoc.tutor_name} — {activeDoc.original_name}
                  </h2>
                  <p className="text-xs text-[var(--mid)]">
                    Drag rectangles on the canvas below to redact sensitive digits. Zero raw Aadhaar digits are logged.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleReject(activeDoc.id)}
                  className="gk-btn-outline text-xs border-[var(--red)]/30 text-[var(--red)]"
                >
                  <XCircle className="w-3.5 h-3.5" /> Reject Doc
                </button>
              </div>
              <RedactionCanvas
                docName={activeDoc.original_name}
                tutorName={activeDoc.tutor_name}
                last4={activeDoc.masked_last4}
                onSubmit={(count) => handleApproveRedaction(activeDoc.id, count)}
              />
            </div>
          ) : (
            <div className="gk-card p-10 text-center text-xs text-[var(--mid)]">
              Select a staged document to review.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
