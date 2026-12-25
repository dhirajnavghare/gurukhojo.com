"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Building2, Users, Zap } from "lucide-react";
import { MOCK_AGENCIES, MOCK_LEADS, MOCK_TUTORS } from "@/lib/mock-data";
import { KpiCard } from "@/components/KpiCard";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

export default function AgencyPage() {
  const { showToast } = useRole();
  const agency = MOCK_AGENCIES[0];
  const [tutors, setTutors] = useState(
    MOCK_TUTORS.filter((t) => t.agency_id === agency.id)
  );

  const toggleDirectAccess = (id: string) => {
    const target = tutors.find((t) => t.id === id);
    const next = !target?.direct_access;
    setTutors((prev) =>
      prev.map((t) => (t.id === id ? { ...t, direct_access: next } : t))
    );
    fetch("/api/v1/agency/tutors", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tutor_id: id, direct_access: next }),
    }).catch(() => {});
    showToast("Updated tutor direct_access flag (§2.7)");
  };

  const toggleBusy = (id: string) => {
    const target = tutors.find((t) => t.id === id);
    const nextAvail = target?.availability_status === "AVAILABLE" ? "BUSY" : "AVAILABLE";
    setTutors((prev) =>
      prev.map((t) => (t.id === id ? { ...t, availability_status: nextAvail } : t))
    );
    fetch("/api/v1/agency/tutors", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tutor_id: id, availability_status: nextAvail }),
    }).catch(() => {});
    showToast("Updated affiliated tutor availability");
  };

  const agencyLeads = MOCK_LEADS.filter((l) => l.agency_name === agency.agency_name);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-[var(--dark)]">
              {agency.agency_name}
            </h1>
            <StatusBadge variant="purple">Single-City: {agency.city_name}</StatusBadge>
          </div>
          <p className="text-sm text-[var(--mid)]">
            Commission: {agency.commission_rate}% · GSTIN: <code className="text-xs">{agency.gst_number}</code> · Last heartbeat: {agency.last_active_minutes_ago}m ago
          </p>
        </div>

        <div className="flex gap-2">
          <Link href="/agency/staff" className="gk-btn-outline text-xs">
            <Users className="w-3.5 h-3.5" /> Agency Staff ({agency.staff_used}/{agency.staff_limit})
          </Link>
          <Link href="/agency/onboarding" className="gk-btn-outline text-xs">
            <Building2 className="w-3.5 h-3.5" /> Setup Info
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Affiliated Tutors" value={agency.tutors_count} tone="brand" />
        <KpiCard label="Open Agency Leads" value={agency.open_leads} sub="Round-Robin pool" tone="amber" />
        <KpiCard label="Staff Limit" value={`${agency.staff_used} / ${agency.staff_limit}`} sub="Set by Main Admin" tone="default" />
        <KpiCard label="Heartbeat Status" value="Online" sub="Auto-routes if offline >15m" tone="green" />
      </div>

      {/* Tutor Roster */}
      <div className="gk-card p-5 space-y-3">
        <h2 className="text-sm font-bold text-[var(--dark)]">
          Affiliated Tutor Roster (Direct Access &amp; Availability)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 px-3">Tutor</th>
                <th className="py-2 px-3">Stream / Mode</th>
                <th className="py-2 px-3">Score</th>
                <th className="py-2 px-3">Availability</th>
                <th className="py-2 px-3">Direct Access (§2.7)</th>
                <th className="py-2 px-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {tutors.map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 px-3 font-semibold">{t.full_name}</td>
                  <td className="py-2.5 px-3 text-[var(--mid)]">
                    {t.stream} · {t.teaching_mode}
                  </td>
                  <td className="py-2.5 px-3 font-bold text-[var(--brand)]">
                    {t.composite_score.toFixed(1)}
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusBadge variant={t.availability_status === "AVAILABLE" ? "green" : "amber"}>
                      {t.availability_status}
                    </StatusBadge>
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusBadge variant={t.direct_access ? "purple" : "gray"}>
                      <Zap className="w-3 h-3" />
                      {t.direct_access ? "DIRECT" : "AGENCY QUEUE"}
                    </StatusBadge>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => toggleBusy(t.id)}
                        className="gk-btn-outline text-[11px] py-1 px-2"
                      >
                        Toggle Busy
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleDirectAccess(t.id)}
                        className="gk-btn-outline text-[11px] py-1 px-2"
                      >
                        Toggle Direct
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Agency Scoped Leads */}
      <div className="gk-card p-5 space-y-3">
        <h2 className="text-sm font-bold text-[var(--dark)]">Agency-Scoped Leads</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 px-3">Lead ID</th>
                <th className="py-2 px-3">Requirement</th>
                <th className="py-2 px-3">Area</th>
                <th className="py-2 px-3">Tutor</th>
                <th className="py-2 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {agencyLeads.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-3 font-mono">{l.id}</td>
                  <td className="py-2.5 px-3 font-medium">
                    {l.subject_name} · {l.level_name}
                  </td>
                  <td className="py-2.5 px-3">{l.area_name}</td>
                  <td className="py-2.5 px-3">{l.assigned_tutor_name}</td>
                  <td className="py-2.5 px-3">
                    <StatusBadge variant={leadStatusVariant(l.status)}>
                      {l.status}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
