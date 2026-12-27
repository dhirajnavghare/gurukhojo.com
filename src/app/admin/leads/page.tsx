"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, RotateCcw, Search } from "lucide-react";
import { humanizeStatus, leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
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
  const { role, showToast } = useRole();
  const isMainAdmin = role === "MAIN_ADMIN";
  const [leads, setLeads] = useState<AdminLeadRow[]>([]);
  const [tutors, setTutors] = useState<TutorOption[]>([]);
  const [filter, setFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTutor, setSelectedTutor] = useState<Record<string, string>>({});
  const [confirmReopen, setConfirmReopen] = useState<Record<string, boolean>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const leadsRes = await fetch("/api/v1/admin/leads?limit=100", { credentials: "same-origin" });
      if (leadsRes.ok) {
        const ld = await leadsRes.json();
        setLeads(Array.isArray(ld.leads) ? ld.leads : Array.isArray(ld.data) ? ld.data : []);
      } else {
        const body = await leadsRes.json().catch(() => null);
        setError(body?.message || "Unable to load leads.");
      }
      if (isMainAdmin) {
        const tutorsRes = await fetch("/api/v1/admin/tutors?account_status=ACTIVE&limit=100", {
          credentials: "same-origin",
        });
        if (tutorsRes.ok) {
          const td = await tutorsRes.json();
          setTutors(Array.isArray(td.data) ? td.data : []);
        } else {
          const tb = await tutorsRes.json().catch(() => null);
          setError((prev) => prev || tb?.message || "Unable to load active tutors for reassignment.");
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leads.");
    } finally {
      setLoading(false);
    }
  }, [isMainAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filtered = leads.filter((l) => {
    if (filter !== "ALL" && l.status !== filter) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      l.id.toLowerCase().includes(q) ||
      l.subject_name.toLowerCase().includes(q) ||
      l.level_name.toLowerCase().includes(q) ||
      l.area_name.toLowerCase().includes(q) ||
      (l.assigned_tutor_name || "").toLowerCase().includes(q)
    );
  });

  const handleReassign = async (leadId: string) => {
    const tutorId = selectedTutor[leadId] || tutors[0]?.id;
    if (!tutorId) {
      showToast("No active tutor available for reassignment.");
      return;
    }
    const currentLead = leads.find((l) => l.id === leadId);
    if (
      currentLead &&
      (currentLead.status === "ACCEPTED" || currentLead.status === "DEMO_SCHEDULED") &&
      !window.confirm(
        `Lead ${leadId} is currently ${humanizeStatus(currentLead.status)} with ${currentLead.assigned_tutor_name || "a tutor"}. Reassign it to another tutor?`
      )
    ) {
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
      setConfirmReopen((prev) => {
        if (!(leadId in prev)) return prev;
        const next = { ...prev };
        delete next[leadId];
        return next;
      });
      showToast(`Lead ${leadId} reopened to ${body?.status || "UNASSIGNED"}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Lead Pipeline & Override"
        description="Platform-wide visibility with escalation flags, active-tutor reassignment, and 7-day student-confirmed reopen."
        breadcrumbs={[
          { label: "Admin Dashboard", href: "/admin" },
          { label: "Lead Pipeline" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-sm text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="gk-tab-bar flex-1 min-w-0">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`gk-tab ${filter === f ? "gk-tab-active" : ""}`}
            >
              {f === "ALL" ? "All Leads" : humanizeStatus(f)}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            aria-label="Search leads by ID, subject, area, or tutor"
            className="gk-input pl-9 text-sm"
            placeholder="Search ID, subject, area…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="gk-card overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-[var(--mid)]">Loading leads…</div>
        ) : filtered.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<Search className="w-5 h-5" />}
              title="No leads match this view"
              description="Try switching status tabs or clearing your search filter."
            />
          </div>
        ) : (
          <table className="gk-table">
            <thead>
              <tr>
                <th>Lead ID</th>
                <th>Requirement</th>
                <th>Area</th>
                <th>Tutor / Agency</th>
                <th>Status / Flags</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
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
                        {humanizeStatus(l.status)}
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
                          {isMainAdmin ? (
                            <button
                              type="button"
                              disabled={busyId === l.id}
                              onClick={() => handleReopen(l.id)}
                              className="gk-btn-outline gk-btn-sm"
                            >
                              <RotateCcw className="w-3 h-3" /> Reopen
                            </button>
                          ) : (
                            <span className="text-[11px] text-[var(--mid)]">Main Admin override only</span>
                          )}
                        </div>
                      ) : !isMainAdmin ? (
                        <span className="text-[11px] text-[var(--mid)]">View only (Main Admin overrides)</span>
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
