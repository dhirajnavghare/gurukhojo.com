"use client";

import React, { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { MOCK_LEADS, MOCK_TUTORS } from "@/lib/mock-data";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

const FILTERS = ["ALL", "UNASSIGNED", "ASSIGNED", "ACCEPTED", "DEMO_SCHEDULED", "CONVERTED", "CLOSED"];

export default function AdminLeadsPage() {
  const { showToast } = useRole();
  const [leads, setLeads] = useState(MOCK_LEADS);
  const [filter, setFilter] = useState("ALL");

  useEffect(() => {
    fetch("/api/v1/admin/leads", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.leads && data.leads.length > 0) {
          setLeads(data.leads);
        }
      })
      .catch(() => {});
  }, []);

  const filtered = filter === "ALL" ? leads : leads.filter((l) => l.status === filter);

  const handleReassign = async (leadId: string) => {
    const nextTutor = MOCK_TUTORS[0];
    setLeads((prev) =>
      prev.map((l) =>
        l.id === leadId
          ? { ...l, status: "ASSIGNED", assigned_tutor_name: nextTutor.full_name, escalated: false }
          : l
      )
    );
    await fetch("/api/v1/admin/leads", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lead_id: leadId, tutor_id: nextTutor.id }),
    }).catch(() => {});
    showToast(`Lead ${leadId} reassigned to ${nextTutor.full_name}`);
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Lead Pipeline &amp; Override
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Platform-wide visibility across all 6 lifecycle states with 4-hour escalation &amp; 72-hour stagnation alerts.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
              filter === f
                ? "bg-[var(--brand)] text-white border-[var(--brand)]"
                : "bg-white text-[var(--dark3)] border-[var(--border)]"
            }`}
          >
            {f.replace("_", " ")}
          </button>
        ))}
      </div>

      <div className="gk-card overflow-x-auto">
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
            {filtered.map((l) => (
              <tr key={l.id}>
                <td className="py-3 px-4 font-mono">{l.id}</td>
                <td className="py-3 px-4">
                  <div className="font-semibold text-[var(--dark)]">
                    {l.subject_name} · {l.level_name}
                  </div>
                  <div className="text-[var(--mid)]">
                    {l.preferred_mode} · ₹{l.budget_min}–{l.budget_max}
                  </div>
                </td>
                <td className="py-3 px-4">
                  {l.area_name}, {l.city_name}
                </td>
                <td className="py-3 px-4">
                  <div className="font-medium">{l.assigned_tutor_name ?? "—"}</div>
                  {l.agency_name && (
                    <div className="text-[11px] text-[var(--mid)]">{l.agency_name}</div>
                  )}
                </td>
                <td className="py-3 px-4 space-x-1">
                  <StatusBadge variant={leadStatusVariant(l.status)}>
                    {l.status.replace("_", " ")}
                  </StatusBadge>
                  {l.escalated && <StatusBadge variant="red">4h Escalated</StatusBadge>}
                  {l.stale_72h && <StatusBadge variant="amber">72h Stale</StatusBadge>}
                </td>
                <td className="py-3 px-4">
                  {l.status !== "CONVERTED" && l.status !== "CLOSED" && (
                    <button
                      type="button"
                      onClick={() => handleReassign(l.id)}
                      className="gk-btn-outline text-[11px] py-1 px-2.5"
                    >
                      <RefreshCw className="w-3 h-3" /> Reassign
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
