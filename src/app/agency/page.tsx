"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Building2, Users, Zap } from "lucide-react";
import { KpiCard } from "@/components/KpiCard";
import { humanizeStatus, leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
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
  assignment_history?: Array<{
    tutor_name: string;
    status: string;
    assigned_at: string;
    responded_at: string | null;
  }>;
}

interface AgencyComplaintRow {
  id: string;
  tutor_name: string;
  category: string | null;
  description: string;
  tutor_response: string | null;
  status: string;
  created_at: string;
}

export default function AgencyPage() {
  const { role, showToast } = useRole();
  const canManageAgency = role === "AGENCY_ADMIN" || role === "MAIN_ADMIN";
  const [tutors, setTutors] = useState<AgencyTutorRow[]>([]);
  const [leads, setLeads] = useState<AgencyLeadRow[]>([]);
  const [complaints, setComplaints] = useState<AgencyComplaintRow[]>([]);
  const [staffUsed, setStaffUsed] = useState(0);
  const [staffLimit, setStaffLimit] = useState(0);
  const [tutorUsed, setTutorUsed] = useState(0);
  const [tutorLimit, setTutorLimit] = useState(20);
  const [newTutorName, setNewTutorName] = useState("");
  const [newTutorMobile, setNewTutorMobile] = useState("");
  const [newTutorEmail, setNewTutorEmail] = useState("");
  const [newTutorDirect, setNewTutorDirect] = useState(false);
  const [creatingTutor, setCreatingTutor] = useState(false);
  const [busyTutorId, setBusyTutorId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, lRes, sRes, cRes] = await Promise.all([
        fetch("/api/v1/agency/tutors", { credentials: "same-origin" }),
        fetch("/api/v1/agency/leads", { credentials: "same-origin" }),
        fetch("/api/v1/agency/staff", { credentials: "same-origin" }),
        fetch("/api/v1/agency/complaints", { credentials: "same-origin" }),
      ]);
      const failedParts: string[] = [];
      if (tRes.ok) {
        const td = await tRes.json();
        setTutors(Array.isArray(td.tutors) ? td.tutors : []);
        setTutorUsed(Number(td.tutor_used ?? (Array.isArray(td.tutors) ? td.tutors.length : 0)));
        setTutorLimit(Number(td.tutor_limit ?? 20));
      } else {
        const body = await tRes.json().catch(() => null);
        failedParts.push(body?.message || "agency roster");
      }
      if (lRes.ok) {
        const ld = await lRes.json();
        setLeads(Array.isArray(ld.leads) ? ld.leads : []);
      } else {
        failedParts.push("agency leads");
      }
      if (sRes.ok) {
        const sd = await sRes.json();
        setStaffUsed(Number(sd.staff_used ?? 0));
        setStaffLimit(Number(sd.staff_limit ?? 0));
      } else {
        failedParts.push("staff count");
      }
      if (cRes.ok) {
        const cd = await cRes.json();
        setComplaints(Array.isArray(cd.complaints) ? cd.complaints : []);
      } else {
        failedParts.push("complaints");
      }
      if (failedParts.length > 0) {
        setError(`Could not load: ${failedParts.join(", ")}.`);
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
    setBusyTutorId(tutor.id);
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
    } finally {
      setBusyTutorId(null);
    }
  };

  const toggleBusy = async (tutor: AgencyTutorRow) => {
    const nextAvail = tutor.availability_status === "AVAILABLE" ? "BUSY" : "AVAILABLE";
    setBusyTutorId(tutor.id);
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
    } finally {
      setBusyTutorId(null);
    }
  };

  const handleCreateTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const mobileClean = newTutorMobile.trim();
    const emailClean = newTutorEmail.trim();
    if (!newTutorName.trim() || (!mobileClean && !emailClean)) {
      setError("Enter tutor name and either a 10-digit mobile number or email address.");
      return;
    }
    if (mobileClean && !/^[6-9]\d{9}$/.test(mobileClean)) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    if (emailClean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setError("Enter a valid tutor email address.");
      return;
    }
    setCreatingTutor(true);
    try {
      const res = await fetch("/api/v1/agency/tutors", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: newTutorName.trim(),
          mobile: newTutorMobile.trim() || undefined,
          email: newTutorEmail.trim() || undefined,
          direct_access: newTutorDirect,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not create affiliated tutor.");
        return;
      }
      setNewTutorName("");
      setNewTutorMobile("");
      setNewTutorEmail("");
      setNewTutorDirect(false);
      showToast("Affiliated tutor created (PENDING onboarding review).");
      await loadData();
    } catch {
      setError("Network error creating affiliated tutor.");
    } finally {
      setCreatingTutor(false);
    }
  };

  const openLeadCount = leads.filter((l) => l.status === "UNASSIGNED" || l.status === "ASSIGNED").length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Agency Console"
        description="Manage affiliated tutors, availability, direct-access routing, and agency-scoped enquiries."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Agency Console" }]}
        actions={
          <>
            <Link href="/agency/staff" className="gk-btn-outline text-xs">
              <Users className="w-3.5 h-3.5" /> Agency Staff ({staffUsed}/{staffLimit || "—"})
            </Link>
            <Link href="/agency/onboarding" className="gk-btn-outline text-xs">
              <Building2 className="w-3.5 h-3.5" /> Setup Info
            </Link>
          </>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Affiliated Tutors" value={`${tutorUsed} / ${tutorLimit}`} sub="Agency tutor cap" tone="brand" />
        <KpiCard label="Open Agency Leads" value={openLeadCount} sub="Agency-scoped pool" tone="amber" />
        <KpiCard label="Staff Limit" value={`${staffUsed} / ${staffLimit || "—"}`} sub="Set by Main Admin" tone="default" />
        <KpiCard label="Verified Tutors" value={tutors.filter((t) => Boolean(t.is_verified)).length} tone="green" />
      </div>

      {canManageAgency && (
      <form onSubmit={handleCreateTutor} noValidate className="gk-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--dark)]">Add Affiliated Tutor</h2>
          <span className="text-xs text-[var(--mid)]">
            {tutorUsed} / {tutorLimit} slots used · Single-city constraint applies
          </span>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <input
            aria-label="Tutor full name"
            className="gk-input text-xs"
            placeholder="Tutor full name"
            value={newTutorName}
            onChange={(e) => setNewTutorName(e.target.value)}
          />
          <input
            aria-label="Tutor 10-digit mobile number"
            className="gk-input text-xs font-mono"
            placeholder="10-digit mobile (optional)"
            maxLength={10}
            value={newTutorMobile}
            onChange={(e) => setNewTutorMobile(e.target.value.replace(/\D/g, ""))}
          />
          <input
            aria-label="Tutor email address"
            type="email"
            className="gk-input text-xs"
            placeholder="Email address (optional)"
            value={newTutorEmail}
            onChange={(e) => setNewTutorEmail(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-[var(--dark3)] cursor-pointer">
            <input
              type="checkbox"
              checked={newTutorDirect}
              onChange={(e) => setNewTutorDirect(e.target.checked)}
              className="accent-[var(--brand)]"
            />
            <span>Enable Direct Access (bypass agency lead queue)</span>
          </label>
          <button
            type="submit"
            disabled={creatingTutor || tutorUsed >= tutorLimit}
            className="gk-btn-primary text-xs py-2 disabled:opacity-50"
          >
            {creatingTutor ? "Creating…" : "Create Tutor Account"}
          </button>
        </div>
      </form>
      )}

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
                <table className="gk-table">
                  <thead>
                    <tr>
                      <th>Tutor</th>
                      <th>Stream / Mode</th>
                      <th>Response / Accept</th>
                      <th>Availability</th>
                      <th>Direct Access</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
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
                              disabled={busyTutorId === t.id}
                              onClick={() => toggleBusy(t)}
                              className="gk-btn-outline gk-btn-sm"
                            >
                              Toggle Busy
                            </button>
                            {canManageAgency && (
                              <button
                                type="button"
                                disabled={busyTutorId === t.id}
                                onClick={() => toggleDirectAccess(t)}
                                className="gk-btn-outline gk-btn-sm"
                              >
                                Toggle Direct
                              </button>
                            )}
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
                        <th className="py-2 px-3">Accept / Reject History</th>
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
                          <td className="py-2.5 px-3 text-[11px] text-[var(--mid)]">
                            {Array.isArray(l.assignment_history) && l.assignment_history.length > 0
                              ? l.assignment_history
                                  .slice(0, 3)
                                  .map((h) => `${h.tutor_name}: ${h.status}`)
                                  .join(" · ")
                              : "—"}
                          </td>
                          <td className="py-2.5 px-3">
                          <StatusBadge variant={leadStatusVariant(l.status)}>
                            {humanizeStatus(l.status)}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="gk-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--dark)]">
              Complaints About Affiliated Tutors ({complaints.length})
            </h2>
            {complaints.length === 0 ? (
              <div className="text-xs text-[var(--mid)] py-2">
                No complaints filed against your agency&apos;s tutors.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)] text-xs">
                {complaints.map((c) => (
                  <div key={c.id} className="py-3 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--dark)]">
                        {c.tutor_name} — {c.category || "General"}
                      </span>
                      <StatusBadge variant={c.status === "OPEN" || c.status === "UNDER_REVIEW" ? "amber" : "green"}>
                        {c.status.replace(/_/g, " ")}
                      </StatusBadge>
                    </div>
                    <p className="text-[var(--dark3)]">{c.description}</p>
                    {c.tutor_response && (
                      <p className="text-[11px] text-[var(--mid)]">
                        <strong>Tutor response:</strong> {c.tutor_response}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
