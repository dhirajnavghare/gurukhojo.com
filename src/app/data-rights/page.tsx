"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, FileDown, Trash2, MessageSquareWarning, LogIn } from "lucide-react";
import { useRole } from "@/lib/role-context";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import type { ConsentRecord } from "@/lib/types";

export default function DataRightsPage() {
  const { showToast } = useRole();
  const [grievanceText, setGrievanceText] = useState("");
  const [submitted, setSubmitted] = useState<string[]>([]);
  const [busyType, setBusyType] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [consents, setConsents] = useState<ConsentRecord[] | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/v1/privacy/consents", { credentials: "same-origin" })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          setIsSignedIn(false);
          setConsents(null);
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { consents?: ConsentRecord[] };
          setIsSignedIn(true);
          setConsents(data.consents ?? []);
          return;
        }
        setError("Could not verify your consent history right now. Please try again shortly.");
      })
      .catch(() => {
        if (active) {
          setError("Network error while checking your consent history.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const submitRequest = async (type: string, label: string, details?: string) => {
    setError(null);
    setBusyType(type);
    try {
      const res = await fetch(`/api/v1/privacy/${type}`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ details }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(data.message || `Could not submit ${label.toLowerCase()}. Please try again.`);
        return false;
      }
      setSubmitted((prev) => [`${label} — ${new Date().toLocaleTimeString()}`, ...prev]);
      showToast(`${label} submitted successfully.`);
      return true;
    } catch {
      setError("Network error while submitting your request. Please try again.");
      return false;
    } finally {
      setBusyType(null);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Data & Privacy Rights"
        description="Request a copy of your account data, request account deletion, or file a privacy grievance."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Data & Privacy Rights" }]}
      />

      {error && (
        <div
          role="alert"
          className="rounded-xl bg-[var(--red-light)] border border-[var(--red)]/30 px-4 py-3 text-xs text-[var(--red)] font-medium"
        >
          {error}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="gk-card p-5 space-y-3">
          <div className="flex items-center gap-2.5 font-bold text-base text-[var(--dark)]">
            <span className="w-9 h-9 rounded-xl bg-[var(--blue-light)] text-[var(--blue)] flex items-center justify-center shrink-0">
              <FileDown className="w-4 h-4" />
            </span>
            Request Personal Data Copy
          </div>
          <p className="text-sm text-[var(--mid)] leading-relaxed">
            Request a summary of your profile details, submitted requirements, and recorded consent history. Requires a verified sign-in.
          </p>
          {isSignedIn ? (
            <button
              type="button"
              disabled={busyType === "access-requests"}
              onClick={() => submitRequest("access-requests", "Access Request")}
              className="gk-btn-outline"
            >
              {busyType === "access-requests" ? "Submitting…" : "Submit Access Request"}
            </button>
          ) : (
            <Link href="/auth?next=/data-rights" className="gk-btn-outline inline-flex items-center gap-1.5">
              <LogIn className="w-4 h-4" /> Sign In to Request Copy
            </Link>
          )}
        </div>

        <div className="gk-card p-5 space-y-3">
          <div className="flex items-center gap-2.5 font-bold text-base text-[var(--dark)]">
            <span className="w-9 h-9 rounded-xl bg-[var(--red-light)] text-[var(--red)] flex items-center justify-center shrink-0">
              <Trash2 className="w-4 h-4" />
            </span>
            Request Account Erasure
          </div>
          <p className="text-sm text-[var(--mid)] leading-relaxed">
            Request deletion and anonymisation of your personal details. Certain minimal records are retained strictly where required by law or to prevent abuse.
          </p>
          {isSignedIn ? (
            <button
              type="button"
              disabled={busyType === "erasure-requests"}
              onClick={() => {
                if (
                  window.confirm(
                    "Submit an account erasure request? Personal details will be anonymised once reviewed."
                  )
                ) {
                  void submitRequest("erasure-requests", "Erasure Request");
                }
              }}
              className="gk-btn-outline border-[var(--red)]/30 text-[var(--red)]"
            >
              {busyType === "erasure-requests" ? "Submitting…" : "Submit Erasure Request"}
            </button>
          ) : (
            <Link href="/auth?next=/data-rights" className="gk-btn-outline inline-flex items-center gap-1.5">
              <LogIn className="w-4 h-4" /> Sign In to Request Deletion
            </Link>
          )}
        </div>
      </div>

      <div className="gk-card p-5 space-y-3">
        <label htmlFor="privacy-grievance-text" className="flex items-center gap-2 font-bold text-sm text-[var(--dark)]">
          <MessageSquareWarning className="w-4 h-4 text-[var(--amber)]" />
          File a Privacy Grievance
        </label>
        <textarea
          id="privacy-grievance-text"
          className="gk-input min-h-[88px]"
          placeholder="Describe your privacy concern or data correction request..."
          value={grievanceText}
          onChange={(e) => setGrievanceText(e.target.value)}
        />
        <button
          type="button"
          disabled={!grievanceText.trim() || busyType === "grievances"}
          onClick={async () => {
            const ok = await submitRequest("grievances", "Privacy Grievance", grievanceText.trim());
            if (ok) setGrievanceText("");
          }}
          className="gk-btn-primary text-xs"
        >
          {busyType === "grievances" ? "Submitting…" : "Submit Grievance"}
        </button>
      </div>

      <div className="gk-card p-5 space-y-3">
        <div className="flex items-center gap-2 font-bold text-sm text-[var(--dark)]">
          <ShieldCheck className="w-4 h-4 text-[var(--green)]" />
          Your Consent History
        </div>
        {!isSignedIn ? (
          <p className="text-xs text-[var(--mid)]">
            Sign in with your verified email address or mobile number to view your personal consent records. No visitor data is displayed without authentication.
          </p>
        ) : !consents || consents.length === 0 ? (
          <p className="text-xs text-[var(--mid)]">No consent records found for your account yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                <tr>
                  <th className="py-2 px-3">Notice Version</th>
                  <th className="py-2 px-3">Purpose</th>
                  <th className="py-2 px-3">Accepted At</th>
                  <th className="py-2 px-3">Parental Consent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {consents.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 px-3 font-mono">{c.consent_version}</td>
                    <td className="py-2.5 px-3 font-medium">{c.purpose}</td>
                    <td className="py-2.5 px-3 text-[var(--mid)]">{c.accepted_at}</td>
                    <td className="py-2.5 px-3">
                      <StatusBadge variant={c.parental_consent ? "amber" : "gray"}>
                        {c.parental_consent ? "Yes" : "No"}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {submitted.length > 0 && (
        <div className="gk-card p-4 space-y-2">
          <div className="text-xs font-bold text-[var(--dark)]">Recent Requests</div>
          {submitted.map((item, i) => (
            <div key={i} className="text-xs text-[var(--green)] font-medium">
              • {item}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
