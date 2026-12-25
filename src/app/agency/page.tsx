"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Users, Zap } from "lucide-react";
import { KpiCard } from "@/components/KpiCard";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";
import type { LeadStatus } from "@/lib/types";

interface AgencyTutorRow {
  id: string;
  full_name: string;
  account_status: string;
  stream: string | null;
  teaching_mode: string;
  availability_status: "AVAILABLE" | "BUSY";
  direct_access: number | boolean;
  is_verified: number | boolean;
  response_rate: number | null;
  acceptance_rate: number | null;
}

interface AgencyLeadRow {
  id: string;
  status: LeadStatus;
  agency_routed_at: string | null;
  subject_name: string;
  level_name: string;
  area_name: string;
  assigned_tutor_name: string | null;
}

export default function AgencyPage() {
  const { showToast } = useRole();
  const [tutors, setTutors] = useState<AgencyTutorRow[]>([]);
  const [leads, setLeads] = useState<AgencyLeadRow[]>([]);
  const [staffUsed, setStaffUsed] = useState(0);
  const [staffLimit, setStaffLimit] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, lRes, sRes] = await Promise.all([
        fetch("/api/v1/agency/tutors", { credentials: "same-origin" }),
        fetch("/api/v1/agency/leads", { credentials: "same-origin" }),
        fetch("/api/v1/agency/staff", { credentials: "same-origin" }),
      ]);
      if (tRes.ok) {
        const td = await tRes.json();
        setTutors(Array.isArray(td.tutors) ? td.tutors : []);
      } else {
        const body = await tRes.json().catch(() => null);
        setError(body?.message || "Unable to load agency roster.");
      }
      if (lRes.ok) {
        const ld = await lRes.json();
        setLeads(Array.isArray(ld.leads) ? ld.leads : []);
      }
      if (sRes.ok) {
        const sd = await sRes.json();
        setStaffUsed(Number(sd.staff_used ?? 0));
        setStaffLimit(Number(sd.staff_limit ?? 0));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load agency portal.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleDirectAccess = async (tutor: AgencyTutorRow) => {
    const next = !Boolean(tutor.direct_access);
    try {
      const res = await fetch("/api/v1/agency/tutors", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tutor_id: tutor.id, direct_access: next }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        showToast(body?.message || "Failed to update direct access.");
        return;
      }
      setTutors((prev) =>
        prev.map((t) => (t.id === tutor.id ? { ...t, direct_access: next } : t))
      );
      showToast("Updated tutor direct access flag.");
    } catch {
      showToast("Network error updating direct access.");
    }
  };

  const toggleBusy = async (tutor: AgencyTutorRow) => {
    const nextAvail = tutor.availability_status === "AVAILABLE" ? "BUSY" : "AVAILABLE";
    try {
      const res = await fetch("/api/v1/agency/tutors", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tutor_id: tutor.id, availability_status: nextAvail }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        showToast(body?.message || "Failed to update availability.");
        return;
      }
      setTutors((prev) =>
        prev.map((t) => (t.id === tutor.id ? { ...t, availability_status: nextAvail } : t))
      );
      showToast(`Tutor marked ${nextAvail}.`);
    } catch {
      showToast("Network error updating availability.");
    }
  };

  const openLeadCount = leads.filter((l) => l.status === "UNASSIGNED" || l.status === "ASSIGNED").length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">
            Agency Console
          </h1>
          <p className="text-sm text-[var(--mid)]">
            Manage affiliated tutors, availability, direct-access routing, and agency-scoped leads.
          </p>
        </div>

        <div className="flex gap-2">
          <Link href="/agency/staff" className="gk-btn-outline text-xs">
            <Users className="w-3.5 h-3.5" /> Agency Staff ({staffUsed}/{staffLimit || "—"})
          </Link>
          <Link href="/agency/onboarding" className="gk-btn-outline text-xs">
            <Building2 className="w-3.5 h-3.5" /> Setup Info
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Affiliated Tutors" value={tutors.length} tone="brand" />
        <KpiCard label="Open Agency Leads" value={openLeadCount} sub="Agency-scoped pool" tone="amber" />
        <KpiCard label="Staff Limit" value={`${staffUsed} / ${staffLimit || "—"}`} sub="Set by Main Admin" tone="default" />
        <KpiCard label="Verified Tutors" value={tutors.filter((t) => Boolean(t.is_verified)).length} tone="green" />
      </div>

      {loading ? (
        <div className="gk-card p-8 text-center text-xs text-[var(--mid)]">
          Loading agency data…
        </div>
      ) : (
        <>
          <div className="gk-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--dark)]">
              Affiliated Tutor Roster (Direct Access &amp; Availability)
            </h2>
            {tutors.length === 0 ? (
              <div className="text-xs text-[var(--mid)] py-4">
                No tutors are affiliated with this agency yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2 px-3">Tutor</th>
                      <th className="py-2 px-3">Stream / Mode</th>
                      <th className="py-2 px-3">Response / Accept</th>
                      <th className="py-2 px-3">Availability</th>
                      <th className="py-2 px-3">Direct Access</th>
                      <th className="py-2 px-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {tutors.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 px-3 font-semibold">{t.full_name}</td>
                        <td className="py-2.5 px-3 text-[var(--mid)]">
                          {t.stream || "—"} · {t.teaching_mode}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[var(--brand)]">
                          {t.response_rate ?? 0}% / {t.acceptance_rate ?? 0}%
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusBadge variant={t.availability_status === "AVAILABLE" ? "green" : "amber"}>
                            {t.availability_status}
                          </StatusBadge>
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusBadge variant={Boolean(t.direct_access) ? "purple" : "gray"}>
                            <Zap className="w-3 h-3" />
                            {Boolean(t.direct_access) ? "DIRECT" : "AGENCY QUEUE"}
                          </StatusBadge>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => toggleBusy(t)}
                              className="gk-btn-outline text-[11px] py-1 px-2"
                            >
                              Toggle Busy
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleDirectAccess(t)}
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
            )}
          </div>

          <div className="gk-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--dark)]">Agency-Scoped Leads</h2>
            {leads.length === 0 ? (
              <div className="text-xs text-[var(--mid)] py-4">
                No leads are routed to your agency right now.
              </div>
            ) : (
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
                    {leads.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2.5 px-3 font-mono">{l.id}</td>
                        <td className="py-2.5 px-3 font-medium">
                          {l.subject_name} · {l.level_name}
                        </td>
                        <td className="py-2.5 px-3">{l.area_name}</td>
                        <td className="py-2.5 px-3">{l.assigned_tutor_name || "—"}</td>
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
            )}
          </div>
        </>
      )}
    </div>
  );
}
