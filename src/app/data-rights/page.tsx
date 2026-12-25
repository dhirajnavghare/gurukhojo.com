"use client";

import React, { useState } from "react";
import { ShieldCheck, FileDown, Trash2, MessageSquareWarning } from "lucide-react";
import { MOCK_CONSENTS } from "@/lib/mock-data";
import { useRole } from "@/lib/role-context";
import { StatusBadge } from "@/components/StatusBadge";

export default function DataRightsPage() {
  const { showToast } = useRole();
  const [grievanceText, setGrievanceText] = useState("");
  const [submitted, setSubmitted] = useState<string[]>([]);

  const submitRequest = async (type: string, label: string, details?: string) => {
    await fetch(`/api/v1/privacy/${type}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ details }),
    }).catch(() => {});
    setSubmitted((prev) => [`${label} — ${new Date().toLocaleTimeString()}`, ...prev]);
    showToast(`${label} submitted (POST /api/v1/privacy/${type})`);
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Data &amp; Privacy Rights
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Exercise your DPDP Act 2023 rights via <code>/api/v1/privacy/*</code> endpoints.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="gk-card p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm text-[var(--dark)]">
            <FileDown className="w-4 h-4 text-[var(--blue)]" />
            Request Personal Data Copy
          </div>
          <p className="text-xs text-[var(--mid)]">
            Download a summary of profile data, lead records, and consent timestamps stored for your mobile number.
          </p>
          <button
            type="button"
            onClick={() => submitRequest("access-requests", "Access Request")}
            className="gk-btn-outline text-xs"
          >
            Submit Access Request
          </button>
        </div>

        <div className="gk-card p-5 space-y-3">
          <div className="flex items-center gap-2 font-bold text-sm text-[var(--dark)]">
            <Trash2 className="w-4 h-4 text-[var(--red)]" />
            Request Account Erasure
          </div>
          <p className="text-xs text-[var(--mid)]">
            Triggers legal anonymisation workflow (§18.7). Audit logs and append-only consent hashes remain strictly preserved for compliance.
          </p>
          <button
            type="button"
            onClick={() => submitRequest("erasure-requests", "Erasure Request")}
            className="gk-btn-outline text-xs border-[var(--red)]/30 text-[var(--red)]"
          >
            Submit Erasure Request
          </button>
        </div>
      </div>

      <div className="gk-card p-5 space-y-3">
        <div className="flex items-center gap-2 font-bold text-sm text-[var(--dark)]">
          <MessageSquareWarning className="w-4 h-4 text-[var(--amber)]" />
          File a Privacy Grievance
        </div>
        <textarea
          className="gk-input min-h-[88px]"
          placeholder="Describe your privacy concern or data correction request..."
          value={grievanceText}
          onChange={(e) => setGrievanceText(e.target.value)}
        />
        <button
          type="button"
          disabled={!grievanceText.trim()}
          onClick={() => {
            submitRequest("grievances", "Privacy Grievance");
            setGrievanceText("");
          }}
          className="gk-btn-primary text-xs"
        >
          Submit Grievance
        </button>
      </div>

      <div className="gk-card p-5 space-y-3">
        <div className="flex items-center gap-2 font-bold text-sm text-[var(--dark)]">
          <ShieldCheck className="w-4 h-4 text-[var(--green)]" />
          Append-Only Consent Record (<code>consent_logs</code>)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 px-3">Version</th>
                <th className="py-2 px-3">Purpose</th>
                <th className="py-2 px-3">Accepted At</th>
                <th className="py-2 px-3">Parental</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {MOCK_CONSENTS.map((c) => (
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
