"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";
import type { LeadStatus } from "@/lib/types";

interface AdminLeadRow {
  id: string;
  status: LeadStatus;
  subject_name: string;
  level_name: string;
  area_name: string;
  preferred_mode: string;
  budget_min: number | null;
  budget_max: number | null;
  assigned_tutor_name: string | null;
  agency_name: string | null;
  admin_notes: string | null;
  stale_flagged_at: string | null;
  created_at: string;
}

interface TutorOption {
  id: string;
  full_name: string;
  city_name: string | null;
  account_status: string;
}

const FILTERS = [
  "ALL",
  "UNASSIGNED",
  "ASSIGNED",
  "ACCEPTED",
  "DEMO_SCHEDULED",
  "CONVERTED",
  "EXPIRED_SLA",
  "CLOSED",
];

export default function AdminLeadsPage() {
  const { showToast } = useRole();
  const [leads, setLeads] = useState<AdminLeadRow[]>([]);
  const [tutors, setTutors] = useState<TutorOption[]>([]);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTutor, setSelectedTutor] = useState<Record<string, string>>({});
  const [confirmReopen, setConfirmReopen] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [leadsRes, tutorsRes] = await Promise.all([
        fetch("/api/v1/admin/leads?limit=100", { credentials: "same-origin" }),
        fetch("/api/v1/admin/tutors?account_status=ACTIVE&limit=100", { credentials: "same-origin" }),
      ]);
      if (leadsRes.ok) {
        const ld = await leadsRes.json();
        setLeads(Array.isArray(ld.leads) ? ld.leads : Array.isArray(ld.data) ? ld.data : []);
      } else {
        const body = await leadsRes.json().catch(() => null);
        setError(body?.message || "Unable to load leads.");
      }
      if (tutorsRes.ok) {
        const td = await tutorsRes.json();
        setTutors(Array.isArray(td.data) ? td.data : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leads.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = filter === "ALL" ? leads : leads.filter((l) => l.status === filter);

  const handleReassign = async (leadId: string) => {
    const tutorId = selectedTutor[leadId] || tutors[0]?.id;
    if (!tutorId) {
      showToast("No active tutor available for reassignment.");
      return;
    }
    setBusyId(leadId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/leads/${encodeURIComponent(leadId)}/reassign`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reassign", tutor_id: tutorId, reason: "Admin override" }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Lead reassignment failed.");
        return;
      }
      const chosen = tutors.find((t) => t.id === tutorId);
      showToast(`Lead ${leadId} reassigned to ${chosen?.full_name || tutorId}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusyId(null);
    }
  };

  const handleReopen = async (leadId: string) => {
    if (!confirmReopen[leadId]) {
      setError("Confirm student approval before reopening a closed lead (7-day rule).");
      return;
    }
    setBusyId(leadId);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/leads/${encodeURIComponent(leadId)}/reassign`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reopen",
          student_confirmed: true,
          reason: "Reopened by Main Admin after student confirmation",
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Unable to reopen lead.");
        return;
      }
      showToast(`Lead ${leadId} reopened to UNASSIGNED.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Lead Pipeline &amp; Override
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Platform-wide visibility with escalation flags, active-tutor reassignment, and 7-day student-confirmed reopen.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
              filter === f
                ? "bg-[var(--brand)] text-white border-[var(--brand)]"
                : "bg-[var(--white)] text-[var(--dark3)] border-[var(--border)]"
            }`}
          >
            {f.replace(/_/g, " ")}
          </button>
        ))}
      </div>

      <div className="gk-card overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-xs text-[var(--mid)]">Loading leads…</div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--mid)]">
            No leads found for this filter.
          </div>
        ) : (
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2.5 px-4">Lead ID</th>
                <th className="py-2.5 px-4">Requirement</th>
                <th className="py-2.5 px-4">Area</th>
                <th className="py-2.5 px-4">Tutor / Agency</th>
                <th className="py-2.5 px-4">Status / Flags</th>
                <th className="py-2.5 px-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filtered.map((l) => {
                const isEscalated = Boolean(l.admin_notes?.includes("[ESCALATED]"));
                const isStale = Boolean(l.stale_flagged_at);
                const canReopen = l.status === "CLOSED" || l.status === "EXPIRED_SLA";
                return (
                  <tr key={l.id}>
                    <td className="py-3 px-4 font-mono">{l.id}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[var(--dark)]">
                        {l.subject_name} · {l.level_name}
                      </div>
                      <div className="text-[var(--mid)]">
                        {l.preferred_mode}
                        {l.budget_min !== null && l.budget_max !== null
                          ? ` · ₹${l.budget_min}–${l.budget_max}`
                          : ""}
                      </div>
                    </td>
                    <td className="py-3 px-4">{l.area_name}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium">{l.assigned_tutor_name ?? "—"}</div>
                      {l.agency_name && (
                        <div className="text-[11px] text-[var(--mid)]">{l.agency_name}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 space-x-1">
                      <StatusBadge variant={leadStatusVariant(l.status)}>
                        {l.status.replace(/_/g, " ")}
                      </StatusBadge>
                      {isEscalated && <StatusBadge variant="red">4h Escalated</StatusBadge>}
                      {isStale && <StatusBadge variant="amber">72h Stale</StatusBadge>}
                    </td>
                    <td className="py-3 px-4">
                      {canReopen ? (
                        <div className="flex flex-col gap-1.5 min-w-[160px]">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--dark3)]">
                            <input
                              type="checkbox"
                              checked={Boolean(confirmReopen[l.id])}
                              onChange={(e) =>
                                setConfirmReopen((prev) => ({
                                  ...prev,
                                  [l.id]: e.target.checked,
                                }))
                              }
                            />
                            Student confirmed
                          </label>
                          <button
                            type="button"
                            disabled={busyId === l.id}
                            onClick={() => handleReopen(l.id)}
                            className="gk-btn-outline gk-btn-sm"
                          >
                            <RotateCcw className="w-3 h-3" /> Reopen
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5 min-w-[190px]">
                          <select
                            aria-label={`Select tutor to reassign lead ${l.id}`}
                            className="gk-input gk-input-sm w-32"
                            value={selectedTutor[l.id] || tutors[0]?.id || ""}
                            onChange={(e) =>
                              setSelectedTutor((prev) => ({ ...prev, [l.id]: e.target.value }))
                            }
                          >
                            {tutors.length === 0 ? (
                              <option value="">No active tutors</option>
                            ) : (
                              tutors.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.full_name}
                                </option>
                              ))
                            )}
                          </select>
                          <button
                            type="button"
                            disabled={busyId === l.id || tutors.length === 0}
                            onClick={() => {
                              if (
                                l.status === "CONVERTED" &&
                                !window.confirm("Override and reassign this CONVERTED lead?")
                              ) {
                                return;
                              }
                              void handleReassign(l.id);
                            }}
                            className="gk-btn-outline gk-btn-sm"
                          >
                            <RefreshCw className="w-3 h-3" /> {l.status === "CONVERTED" ? "Override" : "Reassign"}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
