"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, ShieldAlert } from "lucide-react";
import { accountStatusVariant, humanizeStatus, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { useRole } from "@/lib/role-context";
import type { AccountStatus } from "@/lib/types";

type Tab = "COMPLAINTS" | "BLACKLIST" | "AGENCIES" | "STAFF" | "TUTORS" | "STUDENTS" | "AUDIT";

interface StudentAdminRow {
  id: string;
  full_name: string | null;
  email: string | null;
  mobile: string | null;
  account_status: AccountStatus;
  area_name: string | null;
  requirements_count: number;
  last_login_at: string | null;
}

const STAFF_MODULES = [
  "DOC_VERIFICATION",
  "COMPLAINT_MGMT",
  "STUDENT_LEADS",
  "TUTOR_LEADS",
  "FEEDBACK_MGMT",
] as const;

interface CityOption {
  id: string;
  name: string;
}

interface TutorAdminRow {
  id: string;
  user_id: string;
  full_name: string | null;
  account_status: AccountStatus;
  availability_status?: "AVAILABLE" | "BUSY";
  city_name: string | null;
  is_verified: number | boolean;
  profile_completeness: number;
  consecutive_ignores?: number;
  response_penalty_active?: number | boolean;
}

interface ComplaintRow {
  id: string;
  against_tutor_id?: string;
  tutor_name: string;
  category: string | null;
  description: string;
  tutor_response?: string | null;
  is_verified?: number | boolean;
  resolution_note?: string | null;
  status: string;
  created_at: string;
}

interface BlacklistRow {
  id: string;
  mobile: string;
  reason: string;
  created_at: string;
}

interface AgencyRow {
  id: string;
  user_id?: string;
  agency_name: string;
  contact_person: string | null;
  email?: string | null;
  mobile?: string | null;
  city_name: string | null;
  gst_number: string | null;
  tutors_count: number;
  staff_limit: number;
  tutor_limit?: number;
  account_status: AccountStatus;
}

interface StaffRow {
  id: string;
  full_name: string;
  mobile: string | null;
  email?: string | null;
  account_status: string;
  modules: string[];
}

interface AuditRow {
  id: string;
  actor_name: string;
  action: string;
  summary: string;
  created_at: string;
}

export default function AdminTrustSafetyPage() {
  const { showToast } = useRole();
  const [tab, setTab] = useState<Tab>("COMPLAINTS");
  const [complaints, setComplaints] = useState<ComplaintRow[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistRow[]>([]);
  const [agencies, setAgencies] = useState<AgencyRow[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [tutors, setTutors] = useState<TutorAdminRow[]>([]);
  const [students, setStudents] = useState<StudentAdminRow[]>([]);
  const [cities, setCities] = useState<CityOption[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [blMobile, setBlMobile] = useState("");
  const [blReason, setBlReason] = useState("");
  const [agName, setAgName] = useState("");
  const [agContact, setAgContact] = useState("");
  const [agEmail, setAgEmail] = useState("");
  const [agMobile, setAgMobile] = useState("");
  const [agCityId, setAgCityId] = useState("");
  const [agStaffLimit, setAgStaffLimit] = useState(5);
  const [agTutorLimit, setAgTutorLimit] = useState(20);
  const [agCommission, setAgCommission] = useState("");
  const [agGstin, setAgGstin] = useState("");
  const [complaintVerified, setComplaintVerified] = useState<Record<string, boolean>>({});
  const [complaintNotes, setComplaintNotes] = useState<Record<string, string>>({});
  const [stName, setStName] = useState("");
  const [stEmail, setStEmail] = useState("");
  const [stMobile, setStMobile] = useState("");
  const [stModules, setStModules] = useState<string[]>(["DOC_VERIFICATION"]);
  const [tuName, setTuName] = useState("");
  const [tuEmail, setTuEmail] = useState("");
  const [tuMobile, setTuMobile] = useState("");
  const [tuCityId, setTuCityId] = useState("");
  const [tuAgencyId, setTuAgencyId] = useState("");
  const [tuDirectAccess, setTuDirectAccess] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, bRes, aRes, sRes, tRes, stRes, gRes, lRes] = await Promise.all([
        fetch("/api/v1/admin/complaints", { credentials: "same-origin" }),
        fetch("/api/v1/admin/blacklist", { credentials: "same-origin" }),
        fetch("/api/v1/admin/agencies", { credentials: "same-origin" }),
        fetch("/api/v1/admin/staff", { credentials: "same-origin" }),
        fetch("/api/v1/admin/tutors?limit=100", { credentials: "same-origin" }),
        fetch("/api/v1/admin/students", { credentials: "same-origin" }),
        fetch("/api/v1/admin/governance", { credentials: "same-origin" }),
        fetch("/api/v1/admin/audit-logs", { credentials: "same-origin" }),
      ]);
      const failedSources: string[] = [];
      if (cRes.ok) {
        const d = await cRes.json();
        setComplaints(Array.isArray(d.data) ? d.data : []);
      } else failedSources.push("complaints");
      if (bRes.ok) {
        const d = await bRes.json();
        setBlacklist(Array.isArray(d.blacklist) ? d.blacklist : []);
      } else failedSources.push("blacklist");
      if (aRes.ok) {
        const d = await aRes.json();
        setAgencies(Array.isArray(d.agencies) ? d.agencies : []);
      } else failedSources.push("agencies");
      if (sRes.ok) {
        const d = await sRes.json();
        setStaff(Array.isArray(d.staff) ? d.staff : []);
      } else failedSources.push("staff");
      if (tRes.ok) {
        const d = await tRes.json();
        setTutors(Array.isArray(d.data) ? d.data : []);
      } else failedSources.push("tutors");
      if (stRes.ok) {
        const d = await stRes.json();
        setStudents(Array.isArray(d.students) ? d.students : []);
      } else failedSources.push("students");
      if (gRes.ok) {
        const d = await gRes.json();
        const cityList = Array.isArray(d.cities) ? d.cities : [];
        setCities(cityList);
        setAgCityId((prev) => prev || cityList[0]?.id || "");
        setTuCityId((prev) => prev || cityList[0]?.id || "");
      } else failedSources.push("cities");
      if (lRes.ok) {
        const d = await lRes.json();
        const rows = Array.isArray(d.logs) ? d.logs : [];
        setAuditLogs(
          rows.map(
            (l: {
              id: string;
              actor_name?: string;
              action: string;
              new_value?: unknown;
              created_at: string;
            }) => ({
              id: l.id,
              actor_name: l.actor_name || "System",
              action: l.action,
              summary: l.new_value ? JSON.stringify(l.new_value) : "—",
              created_at: String(l.created_at),
            })
          )
        );
      } else failedSources.push("audit logs");
      if (failedSources.length > 0) {
        setError(`Could not load: ${failedSources.join(", ")}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load trust & safety data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const resolveComplaint = async (
    id: string,
    status: "WARNING_ISSUED" | "RESOLVED_NO_ACTION" | "SUSPENDED"
  ) => {
    setError(null);
    setBusyId(id);
    const existing = complaints.find((x) => x.id === id);
    const verified =
      complaintVerified[id] !== undefined
        ? complaintVerified[id]
        : Boolean(existing?.is_verified);
    const note = (complaintNotes[id] || "").trim();
    try {
      const res = await fetch(`/api/v1/admin/complaints/${encodeURIComponent(id)}/resolve`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          is_verified: verified,
          resolution_note: note || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not resolve complaint.");
        return;
      }
      setComplaints((prev) =>
        prev.map((x) =>
          x.id === id ? { ...x, status, is_verified: verified, resolution_note: note || x.resolution_note } : x
        )
      );
      showToast(
        body?.auto_suspended
          ? `Complaint resolved — tutor auto-suspended after reaching threshold.`
          : `Complaint updated to ${status.replace(/_/g, " ")}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusyId(null);
    }
  };

  const regenerateAgencyLink = async (agencyId: string, name: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/agencies/${encodeURIComponent(agencyId)}`, {
        method: "POST",
        credentials: "same-origin",
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not regenerate setup link.");
        return;
      }
      showToast(`Regenerated 48h setup link for ${name} (old link invalidated).`);
    } catch {
      setError("Network error regenerating setup link.");
    }
  };

  const addBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const clean = blMobile.trim();
    const reason = blReason.trim();
    if (!/^[6-9]\d{9}$/.test(clean) || !reason) {
      setError("Enter a valid 10-digit Indian mobile number and abuse reason.");
      return;
    }
    try {
      const res = await fetch("/api/v1/admin/blacklist", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile: clean, reason }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not blacklist mobile.");
        return;
      }
      setBlMobile("");
      setBlReason("");
      showToast("Mobile added to blacklist.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    }
  };

  const removeBlacklist = async (entry: BlacklistRow) => {
    setError(null);
    const digits = entry.mobile.replace(/\D/g, "").slice(-10);
    try {
      const res = await fetch(`/api/v1/admin/blacklist?mobile=${encodeURIComponent(digits)}`, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.message || "Failed to remove from blacklist.");
        return;
      }
      setBlacklist((prev) => prev.filter((x) => x.id !== entry.id));
      showToast(`Removed ${entry.mobile} from blacklist.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    }
  };

  const deleteAccount = async (userId: string, label: string) => {
    if (!window.confirm(`Permanently delete ${label}? This irreversibly erases personal data and revokes all sessions.`)) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}`, {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "X-Confirm-Permanent-Delete": "YES" },
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to delete account.");
        return;
      }
      showToast(`Permanently deleted ${label}.`);
      await loadAll();
    } catch {
      setError("Network error deleting account.");
    }
  };

  const updateAgencyLimits = async (agencyId: string, staffLimit: number, tutorLimit: number) => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/agencies", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agency_id: agencyId,
          staff_limit: staffLimit,
          tutor_limit: tutorLimit,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to update agency limits.");
        return;
      }
      showToast("Updated agency limits.");
      await loadAll();
    } catch {
      setError("Network error updating agency limits.");
    }
  };

  const toggleUserSuspension = async (userId: string, currentlySuspended: boolean, label: string) => {
    const action = currentlySuspended ? "REINSTATE" : "SUSPEND";
    if (action === "SUSPEND" && !window.confirm(`Suspend ${label}? Their active sessions will be revoked immediately.`)) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${encodeURIComponent(userId)}`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || `Failed to ${action.toLowerCase()} ${label}.`);
        return;
      }
      showToast(`${label} ${action === "SUSPEND" ? "suspended" : "reinstated"}.`);
      await loadAll();
    } catch {
      setError("Network error updating account status.");
    }
  };

  const createAgency = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const emailClean = agEmail.trim();
    const mobileClean = agMobile.trim();
    if (!agName.trim() || !agContact.trim() || !agCityId) {
      setError("Agency name, contact person, and city are required.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setError("Enter a valid agency email address.");
      return;
    }
    if (mobileClean && !/^[6-9]\d{9}$/.test(mobileClean)) {
      setError("Enter a valid 10-digit Indian mobile number or leave it blank.");
      return;
    }
    try {
      const res = await fetch("/api/v1/admin/agencies", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agency_name: agName.trim(),
          contact_person: agContact.trim(),
          email: agEmail.trim(),
          mobile: agMobile.trim() || undefined,
          city_id: agCityId,
          staff_limit: agStaffLimit,
          tutor_limit: agTutorLimit,
          commission_rate: agCommission.trim() ? Number(agCommission) : undefined,
          gst_number: agGstin.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not create agency.");
        return;
      }
      setAgName("");
      setAgContact("");
      setAgEmail("");
      setAgMobile("");
      setAgCommission("");
      setAgGstin("");
      showToast("Agency created and 48h setup link dispatched.");
      await loadAll();
    } catch {
      setError("Network error creating agency.");
    }
  };

  const createStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const emailClean = stEmail.trim();
    const mobileClean = stMobile.trim();
    if (!stName.trim()) {
      setError("Staff full name is required.");
      return;
    }
    if (!emailClean && !mobileClean) {
      setError("Provide at least an email address or a 10-digit mobile number.");
      return;
    }
    if (emailClean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setError("Enter a valid staff email address.");
      return;
    }
    if (mobileClean && !/^[6-9]\d{9}$/.test(mobileClean)) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    try {
      const res = await fetch("/api/v1/admin/staff", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: stName.trim(),
          email: stEmail.trim() || undefined,
          mobile: stMobile.trim() || undefined,
          modules: stModules,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not create staff account.");
        return;
      }
      setStName("");
      setStEmail("");
      setStMobile("");
      showToast("Platform staff account created.");
      await loadAll();
    } catch {
      setError("Network error creating staff account.");
    }
  };

  const updateStaffModules = async (userId: string, modules: string[]) => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/staff", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, modules }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not update staff permissions.");
        return;
      }
      showToast("Staff module permissions updated.");
      await loadAll();
    } catch {
      setError("Network error updating staff permissions.");
    }
  };

  const createTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const emailClean = tuEmail.trim();
    const mobileClean = tuMobile.trim();
    if (!tuName.trim()) {
      setError("Tutor full name is required.");
      return;
    }
    if (!emailClean && !mobileClean) {
      setError("Provide at least an email address or a 10-digit mobile number.");
      return;
    }
    if (emailClean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      setError("Enter a valid tutor email address.");
      return;
    }
    if (mobileClean && !/^[6-9]\d{9}$/.test(mobileClean)) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    try {
      const res = await fetch("/api/v1/tutors", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: tuName.trim(),
          email: tuEmail.trim() || undefined,
          mobile: tuMobile.trim() || undefined,
          city_id: tuCityId || null,
          agency_id: tuAgencyId || null,
          direct_access: tuDirectAccess,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not create tutor account.");
        return;
      }
      setTuName("");
      setTuEmail("");
      setTuMobile("");
      setTuAgencyId("");
      setTuDirectAccess(false);
      showToast("Tutor account created.");
      await loadAll();
    } catch {
      setError("Network error creating tutor account.");
    }
  };

  const suspendTutor = async (tutorId: string, currentlySuspended: boolean, name: string) => {
    const action = currentlySuspended ? "REINSTATE" : "SUSPEND";
    if (action === "SUSPEND" && !window.confirm(`Suspend tutor "${name}"? They will be hidden from search and active sessions revoked.`)) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/tutors/${encodeURIComponent(tutorId)}/suspend`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || `Failed to ${action.toLowerCase()} tutor.`);
        return;
      }
      showToast(`${name} ${action === "SUSPEND" ? "suspended" : "reinstated"}.`);
      await loadAll();
    } catch {
      setError("Network error updating tutor status.");
    }
  };

  const toggleTutorBusy = async (tutorId: string, current: "AVAILABLE" | "BUSY" | undefined, name: string) => {
    setError(null);
    const action = current === "BUSY" ? "MARK_AVAILABLE" : "MARK_BUSY";
    try {
      const res = await fetch(`/api/v1/admin/tutors/${encodeURIComponent(tutorId)}/suspend`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to update tutor availability.");
        return;
      }
      showToast(`${name} marked ${action === "MARK_BUSY" ? "BUSY" : "AVAILABLE"}.`);
      await loadAll();
    } catch {
      setError("Network error updating tutor availability.");
    }
  };

  const resetTutorPenalty = async (tutorId: string, name: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/tutors/${encodeURIComponent(tutorId)}/suspend`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "RESET_PENALTY" }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to clear response penalty.");
        return;
      }
      showToast(`Response penalty cleared for ${name}.`);
      await loadAll();
    } catch {
      setError("Network error clearing response penalty.");
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Trust, Safety, Agencies & Audit Log"
        description="Manage complaints, student abuse blacklist, agencies, platform staff, accounts, and the immutable audit trail."
        breadcrumbs={[
          { label: "Admin Dashboard", href: "/admin" },
          { label: "Trust & Safety" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-sm text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="gk-tab-bar">
        {(
          [
            ["COMPLAINTS", `Complaints (${complaints.length})`],
            ["BLACKLIST", `Blacklist (${blacklist.length})`],
            ["AGENCIES", `Agencies (${agencies.length})`],
            ["STAFF", `Staff (${staff.length})`],
            ["TUTORS", `Tutors (${tutors.length})`],
            ["STUDENTS", `Students (${students.length})`],
            ["AUDIT", `Audit Log (${auditLogs.length})`],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`gk-tab ${tab === key ? "gk-tab-active" : ""}`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="gk-card p-8 text-center text-xs text-[var(--mid)]">
          Loading trust &amp; safety data…
        </div>
      ) : (
        <>
          {tab === "COMPLAINTS" && (
            <div className="space-y-3">
              {complaints.length === 0 ? (
                <div className="gk-card p-6 text-center text-xs text-[var(--mid)]">
                  No complaints recorded.
                </div>
              ) : (
                complaints.map((c) => (
                  <div key={c.id} className="gk-card p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-[var(--red)]" />
                        <span className="text-sm font-bold text-[var(--dark)]">
                          {c.tutor_name} — {c.category || "General"}
                        </span>
                        <StatusBadge
                          variant={
                            c.status === "UNDER_REVIEW" || c.status === "SUSPENDED"
                              ? "red"
                              : c.status === "WARNING_ISSUED" || c.status === "RESOLVED_NO_ACTION"
                              ? "green"
                              : "amber"
                          }
                        >
                          {humanizeStatus(c.status)}
                        </StatusBadge>
                      </div>
                      <span className="text-xs text-[var(--mid)]">
                        {String(c.created_at).slice(0, 10)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--dark3)]">{c.description}</p>
                    {c.tutor_response && (
                      <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-xs text-[var(--dark3)]">
                        <strong>Tutor response:</strong> {c.tutor_response}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--dark3)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={complaintVerified[c.id] ?? Boolean(c.is_verified)}
                          onChange={(e) =>
                            setComplaintVerified((prev) => ({ ...prev, [c.id]: e.target.checked }))
                          }
                        />
                        Verified (counts toward auto-suspension threshold)
                      </label>
                      <input
                        aria-label={`Resolution note for complaint ${c.id}`}
                        className="gk-input gk-input-sm flex-1 min-w-[180px]"
                        placeholder="Resolution note / warning text (optional)"
                        value={complaintNotes[c.id] ?? ""}
                        onChange={(e) =>
                          setComplaintNotes((prev) => ({ ...prev, [c.id]: e.target.value }))
                        }
                      />
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyId === c.id || (c.status !== "OPEN" && c.status !== "UNDER_REVIEW")}
                        onClick={() => {
                          if (window.confirm("Issue a formal warning for this complaint?")) {
                            void resolveComplaint(c.id, "WARNING_ISSUED");
                          }
                        }}
                        className="gk-btn-primary gk-btn-sm"
                      >
                        Issue Warning
                      </button>
                      <button
                        type="button"
                        disabled={busyId === c.id || (c.status !== "OPEN" && c.status !== "UNDER_REVIEW")}
                        onClick={() => {
                          if (window.confirm("Suspend this tutor and revoke their active sessions?")) {
                            void resolveComplaint(c.id, "SUSPENDED");
                          }
                        }}
                        className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]"
                      >
                        Suspend Tutor
                      </button>
                      <button
                        type="button"
                        disabled={busyId === c.id || (c.status !== "OPEN" && c.status !== "UNDER_REVIEW")}
                        onClick={() => {
                          if (window.confirm("Dismiss this complaint with no action taken?")) {
                            void resolveComplaint(c.id, "RESOLVED_NO_ACTION");
                          }
                        }}
                        className="gk-btn-outline gk-btn-sm"
                      >
                        Dismiss (No Action)
                      </button>
                      {c.against_tutor_id && (() => {
                        const matchedTutor = tutors.find((t) => t.id === c.against_tutor_id);
                        return matchedTutor ? (
                          <button
                            type="button"
                            onClick={() => deleteAccount(matchedTutor.user_id, `tutor "${matchedTutor.full_name || matchedTutor.id}"`)}
                            className="gk-btn-outline gk-btn-sm border-[var(--red)]/40 text-[var(--red)]"
                          >
                            Remove Tutor Permanently
                          </button>
                        ) : null;
                      })()}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "BLACKLIST" && (
            <div className="space-y-4">
              <form onSubmit={addBlacklist} className="gk-card p-4 grid sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label htmlFor="ts-bl-mobile" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Student Mobile</label>
                  <input
                    id="ts-bl-mobile"
                    autoComplete="off"
                    className="gk-input text-xs font-mono"
                    maxLength={10}
                    value={blMobile}
                    onChange={(e) => setBlMobile(e.target.value.replace(/\D/g, ""))}
                    placeholder="9XXXXXXXXX"
                  />
                </div>
                <div>
                  <label htmlFor="ts-bl-reason" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Abuse Reason</label>
                  <input
                    id="ts-bl-reason"
                    className="gk-input text-xs"
                    value={blReason}
                    onChange={(e) => setBlReason(e.target.value)}
                    placeholder="Confirmed spam / fake leads"
                  />
                </div>
                <button type="submit" className="gk-btn-primary text-xs py-2">
                  <Plus className="w-3.5 h-3.5" /> Blacklist Mobile
                </button>
              </form>

              <div className="gk-card overflow-x-auto">
                {blacklist.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--mid)]">Blacklist is empty.</div>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                      <tr>
                        <th className="py-2.5 px-4">Mobile</th>
                        <th className="py-2.5 px-4">Reason</th>
                        <th className="py-2.5 px-4">Added</th>
                        <th className="py-2.5 px-4">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {blacklist.map((b) => (
                        <tr key={b.id}>
                          <td className="py-3 px-4 font-mono font-semibold">{b.mobile}</td>
                          <td className="py-3 px-4">{b.reason}</td>
                          <td className="py-3 px-4 text-[var(--mid)]">{String(b.created_at).slice(0, 10)}</td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Remove ${b.mobile} from the blacklist?`)) {
                                  void removeBlacklist(b);
                                }
                              }}
                              className="gk-btn-outline gk-btn-sm"
                            >
                              Unblacklist
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {tab === "AGENCIES" && (
            <div className="space-y-4">
              <form onSubmit={createAgency} className="gk-card p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="ts-ag-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Agency Name *</label>
                  <input id="ts-ag-name" className="gk-input text-xs" required value={agName} onChange={(e) => setAgName(e.target.value)} placeholder="Bright Minds Academy" />
                </div>
                <div>
                  <label htmlFor="ts-ag-contact" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Contact Person *</label>
                  <input id="ts-ag-contact" className="gk-input text-xs" required value={agContact} onChange={(e) => setAgContact(e.target.value)} placeholder="Owner name" />
                </div>
                <div>
                  <label htmlFor="ts-ag-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Email *</label>
                  <input id="ts-ag-email" autoComplete="off" className="gk-input text-xs" type="email" required value={agEmail} onChange={(e) => setAgEmail(e.target.value)} placeholder="agency@example.com" />
                </div>
                <div>
                  <label htmlFor="ts-ag-mobile" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Mobile (optional)</label>
                  <input id="ts-ag-mobile" autoComplete="off" className="gk-input text-xs font-mono" maxLength={10} value={agMobile} onChange={(e) => setAgMobile(e.target.value.replace(/\D/g, ""))} placeholder="9XXXXXXXXX" />
                </div>
                <div>
                  <label htmlFor="ts-ag-city" className="text-xs font-semibold text-[var(--dark3)] block mb-1">City *</label>
                  <select id="ts-ag-city" className="gk-input text-xs" required value={agCityId} onChange={(e) => setAgCityId(e.target.value)}>
                    <option value="">Select city</option>
                    {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="ts-ag-staff-limit" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Staff / Tutor Limit</label>
                  <div className="flex gap-2">
                    <input
                      id="ts-ag-staff-limit"
                      type="number"
                      min={1}
                      max={500}
                      className="gk-input text-xs w-1/2"
                      value={agStaffLimit}
                      onChange={(e) => setAgStaffLimit(Math.max(1, Number(e.target.value) || 1))}
                      aria-label="Agency staff limit"
                      title="Max staff accounts"
                    />
                    <input
                      id="ts-ag-tutor-limit"
                      type="number"
                      min={1}
                      max={2000}
                      className="gk-input text-xs w-1/2"
                      value={agTutorLimit}
                      onChange={(e) => setAgTutorLimit(Math.max(1, Number(e.target.value) || 1))}
                      aria-label="Agency tutor limit"
                      title="Max affiliated tutors"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="ts-ag-gstin" className="text-xs font-semibold text-[var(--dark3)] block mb-1">GSTIN / Comm. % (opt.)</label>
                  <div className="flex gap-2">
                    <input id="ts-ag-gstin" className="gk-input text-xs font-mono uppercase flex-1" maxLength={15} value={agGstin} onChange={(e) => setAgGstin(e.target.value.toUpperCase())} placeholder="GSTIN" />
                    <input type="number" min={0} max={100} step="0.5" className="gk-input text-xs w-20" value={agCommission} onChange={(e) => setAgCommission(e.target.value)} placeholder="%" aria-label="Commission rate percent" />
                  </div>
                </div>
                <button type="submit" className="gk-btn-primary text-xs py-2">
                  <Plus className="w-3.5 h-3.5" /> Create Agency
                </button>
              </form>

              <div className="gk-card overflow-x-auto">
                {agencies.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--mid)]">No agencies registered.</div>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                      <tr>
                        <th className="py-2.5 px-4">Agency</th>
                        <th className="py-2.5 px-4">City / GSTIN</th>
                        <th className="py-2.5 px-4">Tutors / Cap</th>
                        <th className="py-2.5 px-4">Staff Limit</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {agencies.map((a) => (
                        <tr key={a.id}>
                          <td className="py-3 px-4">
                            <div className="font-semibold">{a.agency_name}</div>
                            <div className="text-[var(--mid)]">{a.contact_person || "—"}</div>
                            {(a.email || a.mobile) && (
                              <div className="text-[11px] font-mono text-[var(--mid)]">{a.email || a.mobile}</div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <div>{a.city_name || "—"}</div>
                            <div className="font-mono text-[11px] text-[var(--mid)]">{a.gst_number || "—"}</div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                              <span>{a.tutors_count} /</span>
                              <input
                                type="number"
                                min={1}
                                max={2000}
                                aria-label={`Tutor limit for ${a.agency_name}`}
                                className="gk-input gk-input-sm w-16 text-center"
                                value={a.tutor_limit ?? 20}
                                onChange={(e) =>
                                  setAgencies((prev) =>
                                    prev.map((row) =>
                                      row.id === a.id ? { ...row, tutor_limit: Number(e.target.value) } : row
                                    )
                                  )
                                }
                              />
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <input
                              type="number"
                              min={1}
                              max={500}
                              aria-label={`Staff limit for ${a.agency_name}`}
                              className="gk-input gk-input-sm w-16 text-center"
                              value={a.staff_limit}
                              onChange={(e) =>
                                setAgencies((prev) =>
                                  prev.map((row) =>
                                    row.id === a.id ? { ...row, staff_limit: Number(e.target.value) } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge variant={accountStatusVariant(a.account_status)}>
                              {a.account_status}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => regenerateAgencyLink(a.id, a.agency_name)}
                                className="gk-btn-outline gk-btn-sm"
                              >
                                Resend Link
                              </button>
                              <button
                                type="button"
                                onClick={() => updateAgencyLimits(a.id, a.staff_limit, a.tutor_limit ?? 20)}
                                className="gk-btn-outline gk-btn-sm"
                              >
                                Save Limits
                              </button>
                              {a.user_id && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => toggleUserSuspension(a.user_id!, a.account_status === "SUSPENDED", `agency "${a.agency_name}"`)}
                                    className="gk-btn-outline gk-btn-sm"
                                  >
                                    {a.account_status === "SUSPENDED" ? "Reinstate" : "Suspend"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteAccount(a.user_id!, `agency "${a.agency_name}"`)}
                                    className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]"
                                  >
                                    Delete
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {tab === "STAFF" && (
            <div className="space-y-4">
              <form onSubmit={createStaff} className="gk-card p-4 space-y-3">
                <div className="grid sm:grid-cols-4 gap-3 items-end">
                  <div>
                    <label htmlFor="ts-st-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Full Name *</label>
                    <input id="ts-st-name" className="gk-input text-xs" required value={stName} onChange={(e) => setStName(e.target.value)} placeholder="Staff member name" />
                  </div>
                  <div>
                    <label htmlFor="ts-st-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Email</label>
                    <input id="ts-st-email" autoComplete="off" className="gk-input text-xs" type="email" value={stEmail} onChange={(e) => setStEmail(e.target.value)} placeholder="staff@example.com" />
                  </div>
                  <div>
                    <label htmlFor="ts-st-mobile" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Mobile</label>
                    <input id="ts-st-mobile" autoComplete="off" className="gk-input text-xs font-mono" maxLength={10} value={stMobile} onChange={(e) => setStMobile(e.target.value.replace(/\D/g, ""))} placeholder="9XXXXXXXXX" />
                  </div>
                  <button type="submit" className="gk-btn-primary text-xs py-2">
                    <Plus className="w-3.5 h-3.5" /> Create Staff
                  </button>
                </div>
                <div className="flex flex-wrap gap-3 text-xs">
                  {STAFF_MODULES.map((mod) => (
                    <label key={mod} className="inline-flex items-center gap-1.5 text-[var(--dark3)]">
                      <input
                        type="checkbox"
                        checked={stModules.includes(mod)}
                        onChange={(e) =>
                          setStModules((prev) =>
                            e.target.checked ? [...prev, mod] : prev.filter((m) => m !== mod)
                          )
                        }
                      />
                      {mod.replace(/_/g, " ")}
                    </label>
                  ))}
                </div>
              </form>

              <div className="gk-card overflow-x-auto">
                {staff.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--mid)]">No staff accounts found.</div>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                      <tr>
                        <th className="py-2.5 px-4">Staff</th>
                        <th className="py-2.5 px-4">Modules</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {staff.map((s) => {
                        const isAgencyScoped = Array.isArray(s.modules) && s.modules.some((m) => m.startsWith("AGENCY:"));
                        return (
                        <tr key={s.id}>
                          <td className="py-3 px-4">
                            <div className="font-semibold">{s.full_name}</div>
                            <div className="font-mono text-[11px] text-[var(--mid)]">{s.email || s.mobile || "—"}</div>
                            {isAgencyScoped && <div className="text-[10px] font-semibold text-[var(--blue)] mt-0.5">Agency-scoped</div>}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-2">
                              {STAFF_MODULES.map((mod) => {
                                const has = Array.isArray(s.modules) && s.modules.includes(mod);
                                const blockedForAgency =
                                  isAgencyScoped &&
                                  (mod === "DOC_VERIFICATION" || mod === "FEEDBACK_MGMT" || mod === "STUDENT_LEADS");
                                return (
                                  <label
                                    key={mod}
                                    className={`inline-flex items-center gap-1 text-[11px] ${blockedForAgency ? "opacity-40 cursor-not-allowed" : ""}`}
                                    title={blockedForAgency ? "Platform-only module (unavailable for agency-scoped staff)" : undefined}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={blockedForAgency}
                                      checked={has}
                                      onChange={(e) => {
                                        const next = e.target.checked
                                          ? Array.from(new Set([...(s.modules || []), mod]))
                                          : (s.modules || []).filter((m) => m !== mod);
                                        setStaff((prev) => prev.map((row) => (row.id === s.id ? { ...row, modules: next } : row)));
                                      }}
                                    />
                                    {mod.replace(/_/g, " ")}
                                  </label>
                                );
                              })}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge variant={s.account_status === "ACTIVE" ? "green" : "amber"}>
                              {s.account_status}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => updateStaffModules(s.id, s.modules.filter((m) => !m.startsWith("AGENCY:")))}
                                className="gk-btn-outline gk-btn-sm"
                              >
                                Save Modules
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleUserSuspension(s.id, s.account_status === "SUSPENDED", `staff "${s.full_name}"`)}
                                className="gk-btn-outline gk-btn-sm"
                              >
                                {s.account_status === "SUSPENDED" ? "Reinstate" : "Suspend"}
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteAccount(s.id, `staff "${s.full_name}"`)}
                                className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {tab === "TUTORS" && (
            <div className="space-y-4">
              <form onSubmit={createTutor} className="gk-card p-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
                <div>
                  <label htmlFor="ts-tu-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Full Name *</label>
                  <input id="ts-tu-name" className="gk-input text-xs" required value={tuName} onChange={(e) => setTuName(e.target.value)} placeholder="Tutor name" />
                </div>
                <div>
                  <label htmlFor="ts-tu-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Email</label>
                  <input id="ts-tu-email" autoComplete="off" className="gk-input text-xs" type="email" value={tuEmail} onChange={(e) => setTuEmail(e.target.value)} placeholder="tutor@example.com" />
                </div>
                <div>
                  <label htmlFor="ts-tu-mobile" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Mobile</label>
                  <input id="ts-tu-mobile" autoComplete="off" className="gk-input text-xs font-mono" maxLength={10} value={tuMobile} onChange={(e) => setTuMobile(e.target.value.replace(/\D/g, ""))} placeholder="9XXXXXXXXX" />
                </div>
                <div>
                  <label htmlFor="ts-tu-city" className="text-xs font-semibold text-[var(--dark3)] block mb-1">City</label>
                  <select id="ts-tu-city" className="gk-input text-xs" value={tuCityId} onChange={(e) => setTuCityId(e.target.value)}>
                    <option value="">Unassigned</option>
                    {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="ts-tu-agency" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Agency (optional)</label>
                  <select id="ts-tu-agency" className="gk-input text-xs" value={tuAgencyId} onChange={(e) => setTuAgencyId(e.target.value)}>
                    <option value="">Independent</option>
                    {agencies.map((a) => <option key={a.id} value={a.id}>{a.agency_name}</option>)}
                  </select>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--dark3)]">
                    <input type="checkbox" checked={tuDirectAccess} onChange={(e) => setTuDirectAccess(e.target.checked)} />
                    Direct Access
                  </label>
                  <button type="submit" className="gk-btn-primary text-xs py-2">
                    <Plus className="w-3.5 h-3.5" /> Create Tutor
                  </button>
                </div>
              </form>

              <div className="gk-card overflow-x-auto">
                {tutors.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--mid)]">No tutors registered yet.</div>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                      <tr>
                        <th className="py-2.5 px-4">Tutor</th>
                        <th className="py-2.5 px-4">City</th>
                        <th className="py-2.5 px-4">Completeness</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {tutors.map((t) => (
                        <tr key={t.id}>
                          <td className="py-3 px-4 font-semibold">{t.full_name || "Unnamed Tutor"}</td>
                          <td className="py-3 px-4">{t.city_name || "—"}</td>
                          <td className="py-3 px-4">{t.profile_completeness}%</td>
                          <td className="py-3 px-4">
                            <StatusBadge variant={accountStatusVariant(t.account_status)}>
                              {t.account_status}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleTutorBusy(t.id, t.availability_status, t.full_name || "Tutor")}
                                className="gk-btn-outline gk-btn-sm"
                              >
                                {t.availability_status === "BUSY" ? "Set Available" : "Mark Busy"}
                              </button>
                              {(Boolean(t.response_penalty_active) || Number(t.consecutive_ignores ?? 0) > 0) && (
                                <button
                                  type="button"
                                  onClick={() => resetTutorPenalty(t.id, t.full_name || "Tutor")}
                                  className="gk-btn-outline gk-btn-sm border-[var(--amber)]/40 text-[var(--amber)]"
                                >
                                  Clear Penalty ({Number(t.consecutive_ignores ?? 0)})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => suspendTutor(t.id, t.account_status === "SUSPENDED", t.full_name || "Tutor")}
                                className="gk-btn-outline gk-btn-sm"
                              >
                                {t.account_status === "SUSPENDED" ? "Reinstate" : "Suspend"}
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteAccount(t.user_id, `tutor "${t.full_name || t.id}"`)}
                                className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]"
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {tab === "STUDENTS" && (
            <div className="gk-card overflow-x-auto">
              {students.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--mid)]">No student accounts yet.</div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2.5 px-4">Student</th>
                      <th className="py-2.5 px-4">Contact</th>
                      <th className="py-2.5 px-4">Area</th>
                      <th className="py-2.5 px-4">Requirements</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {students.map((st) => (
                      <tr key={st.id}>
                        <td className="py-3 px-4 font-semibold">{st.full_name || "Unnamed Student"}</td>
                        <td className="py-3 px-4 font-mono text-[11px]">{st.email || st.mobile || "—"}</td>
                        <td className="py-3 px-4">{st.area_name || "—"}</td>
                        <td className="py-3 px-4">{st.requirements_count}</td>
                        <td className="py-3 px-4">
                          <StatusBadge variant={accountStatusVariant(st.account_status)}>
                            {st.account_status}
                          </StatusBadge>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleUserSuspension(st.id, st.account_status === "SUSPENDED", `student "${st.full_name || st.id}"`)}
                              className="gk-btn-outline gk-btn-sm"
                            >
                              {st.account_status === "SUSPENDED" ? "Reinstate" : "Suspend"}
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteAccount(st.id, `student "${st.full_name || st.id}"`)}
                              className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === "AUDIT" && (
            <div className="gk-card overflow-x-auto">
              <div className="px-4 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] text-[11px] text-[var(--mid)]">
                <strong>Immutable Read-Only Trail:</strong> No UPDATE or DELETE permitted on <code>audit_logs</code> (retained 12 months). Raw Aadhaar digits are never logged.
              </div>
              {auditLogs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--mid)]">No audit log entries yet.</div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-4">Actor</th>
                      <th className="py-2.5 px-4">Action</th>
                      <th className="py-2.5 px-4">Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-3 px-4 font-mono text-[11px]">{log.created_at}</td>
                        <td className="py-3 px-4 font-semibold">{log.actor_name}</td>
                        <td className="py-3 px-4">
                          <StatusBadge variant="gray">{log.action}</StatusBadge>
                        </td>
                        <td className="py-3 px-4 text-[var(--dark3)]">{log.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
