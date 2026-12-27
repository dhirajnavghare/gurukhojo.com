"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Lock, ShieldCheck, XCircle } from "lucide-react";
import { KpiCard } from "@/components/KpiCard";
import { StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { RedactionCanvas, type RedactionSubmission } from "@/components/RedactionCanvas";
import { useRole } from "@/lib/role-context";

interface RedactionQueueRow {
  id: string;
  tutor_id: string;
  tutor_name: string;
  doc_type: string;
  original_name: string | null;
  ocr_confidence: number | null;
  redaction_locked_by: string | null;
  status: string;
  created_at: string;
}

export default function StaffRedactionPage() {
  const { showToast } = useRole();
  const [queue, setQueue] = useState<RedactionQueueRow[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/staff/redaction-queue", { credentials: "same-origin" });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not load redaction queue.");
        setQueue([]);
        return;
      }
      const data = (await res.json()) as { documents?: RedactionQueueRow[] };
      const docs = Array.isArray(data.documents) ? data.documents : [];
      setQueue(docs);
      setSelectedId((curr) => (docs.some((d) => d.id === curr) ? curr : docs[0]?.id ?? ""));
    } catch {
      setError("Network error loading redaction queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const activeDoc = queue.find((q) => q.id === selectedId) ?? queue[0] ?? null;

  const handleSelectDoc = async (docId: string) => {
    setSelectedId(docId);
    try {
      const res = await fetch(`/api/v1/staff/documents/${docId}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lock" }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        showToast(errData.message || "Could not lock document.");
      }
    } catch {
      // non-fatal lock attempt notice
    }
  };

  const handleSubmitRedaction = async (docId: string, submission: RedactionSubmission) => {
    setBusyDocId(docId);
    setError(null);
    try {
      let res: Response;
      if (submission.redactedBlob || submission.uploadedFile) {
        const form = new FormData();
        form.append("action", "redact");
        form.append("redaction_applied", "true");
        const fileToSend = submission.uploadedFile
          ? submission.uploadedFile
          : new File([submission.redactedBlob!], "redacted.png", { type: "image/png" });
        form.append("redacted_file", fileToSend);
        res = await fetch(`/api/v1/staff/documents/${encodeURIComponent(docId)}`, {
          method: "POST",
          credentials: "same-origin",
          body: form,
        });
      } else {
        res = await fetch(`/api/v1/staff/documents/${encodeURIComponent(docId)}`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "redact",
            external_redaction_confirmed: Boolean(submission.externalRedactionConfirmed),
          }),
        });
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Redaction submission failed.");
        return;
      }
      setQueue((prev) => prev.filter((d) => d.id !== docId));
      showToast(
        submission.redactedBlob
          ? `Burned ${submission.boxCount} redaction box(es) into private PNG storage.`
          : submission.uploadedFile
          ? "Uploaded redacted copy and promoted to private storage."
          : "Document confirmed masked and promoted to private storage."
      );
    } catch {
      setError("Network error submitting redaction.");
    } finally {
      setBusyDocId(null);
    }
  };

  const handleReject = async (docId: string) => {
    if (!window.confirm("Reject this document and ask the tutor to re-upload a clear, masked copy?")) {
      return;
    }
    setBusyDocId(docId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/staff/documents/${encodeURIComponent(docId)}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject", rejection_note: "Re-upload a clear, masked document." }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Document rejection failed.");
        return;
      }
      setQueue((prev) => prev.filter((d) => d.id !== docId));
      showToast("Document rejected; tutor prompted to re-upload.");
    } catch {
      setError("Network error rejecting document.");
    } finally {
      setBusyDocId(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Staff Redaction Queue"
        description="Review and mask sensitive ID digits on uploaded tutor documents before final approval. Locks clear automatically after 10 minutes."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Redaction Queue" }]}
      />

      <div className="gk-card p-3.5 bg-[var(--brand-pale)] border-[var(--brand)]/20 text-xs sm:text-sm text-[var(--dark3)] flex flex-wrap items-center gap-x-5 gap-y-1.5">
        <span className="font-bold text-[var(--brand)]">Quick steps:</span>
        <span><strong>1.</strong> Pick a document on the left</span>
        <span><strong>2.</strong> Cover sensitive ID digits in black (or upload masked PDF)</span>
        <span><strong>3.</strong> Promote to private storage</span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <KpiCard label="Redaction Queue" value={queue.length} sub="Awaiting review" tone="amber" />
        <KpiCard label="Lock Timeout" value="10m" sub="Prevents duplicate edits" tone="brand" />
        <KpiCard label="Virus Scan" value="Optional" sub="ClamAV when configured" tone="green" />
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-[var(--red-light)] border border-[var(--red)]/25 px-4 py-3 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-5 gap-4">
        <div className="lg:col-span-2 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[var(--mid)]">
            Staged Documents ({queue.length})
          </div>
          {loading ? (
            <div className="gk-card p-6 text-center text-xs text-[var(--mid)]">Loading queue…</div>
          ) : queue.length === 0 ? (
            <EmptyState
              tone="success"
              icon={<ShieldCheck className="w-5 h-5" />}
              title="Queue is all clear"
              description="No tutor ID documents are waiting for masking right now."
            />
          ) : (
            queue.map((item) => {
              const selected = activeDoc?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void handleSelectDoc(item.id)}
                  className={`w-full text-left gk-card p-4 space-y-1.5 transition-colors cursor-pointer ${
                    selected ? "border-[var(--brand)] ring-2 ring-[var(--brand)]/15" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[var(--dark)]">{item.tutor_name}</span>
                    <StatusBadge variant="amber">
                      {item.ocr_confidence !== null ? `OCR ${item.ocr_confidence}%` : "Manual Review"}
                    </StatusBadge>
                  </div>
                  <div className="text-xs font-mono text-[var(--mid)] truncate">
                    {item.original_name || "document"} ({item.doc_type})
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--mid)]">
                    <span>{String(item.created_at).slice(0, 16).replace("T", " ")}</span>
                    {item.redaction_locked_by ? (
                      <span className="inline-flex items-center gap-1 text-[var(--amber)] font-semibold">
                        <Lock className="w-3 h-3" /> Locked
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
                    Redact: {activeDoc.tutor_name} — {activeDoc.original_name || activeDoc.doc_type}
                  </h2>
                  <p className="text-xs text-[var(--mid)]">
                    Drag rectangles on the canvas below to confirm sensitive digits are masked before approval.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/v1/tutor/documents/${encodeURIComponent(activeDoc.id)}/download`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gk-btn-outline text-xs"
                  >
                    <Download className="w-3.5 h-3.5" /> View / Download Original
                  </a>
                  <button
                    type="button"
                    disabled={busyDocId === activeDoc.id}
                    onClick={() => void handleReject(activeDoc.id)}
                    className="gk-btn-outline text-xs border-[var(--red)]/30 text-[var(--red)]"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject Doc
                  </button>
                </div>
              </div>
              <RedactionCanvas
                key={activeDoc.id}
                docId={activeDoc.id}
                docName={activeDoc.original_name || activeDoc.doc_type}
                tutorName={activeDoc.tutor_name}
                busy={busyDocId === activeDoc.id}
                onSubmit={(submission) => void handleSubmitRedaction(activeDoc.id, submission)}
              />
            </div>
          ) : (
            <div className="gk-card p-10 text-center text-xs text-[var(--mid)]">
              No staged document selected.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
