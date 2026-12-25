"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, ShieldAlert } from "lucide-react";
import { accountStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";
import type { AccountStatus } from "@/lib/types";

type Tab = "COMPLAINTS" | "BLACKLIST" | "AGENCIES" | "STAFF" | "AUDIT";

interface ComplaintRow {
  id: string;
  tutor_name: string;
  category: string | null;
  description: string;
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
  mobile: string;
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
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [blMobile, setBlMobile] = useState("");
  const [blReason, setBlReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, bRes, aRes, sRes, lRes] = await Promise.all([
        fetch("/api/v1/admin/complaints", { credentials: "same-origin" }),
        fetch("/api/v1/admin/blacklist", { credentials: "same-origin" }),
        fetch("/api/v1/admin/agencies", { credentials: "same-origin" }),
        fetch("/api/v1/admin/staff", { credentials: "same-origin" }),
        fetch("/api/v1/admin/audit-logs", { credentials: "same-origin" }),
      ]);
      if (cRes.ok) {
        const d = await cRes.json();
        setComplaints(Array.isArray(d.data) ? d.data : []);
      }
      if (bRes.ok) {
        const d = await bRes.json();
        setBlacklist(Array.isArray(d.blacklist) ? d.blacklist : []);
      }
      if (aRes.ok) {
        const d = await aRes.json();
        setAgencies(Array.isArray(d.agencies) ? d.agencies : []);
      }
      if (sRes.ok) {
        const d = await sRes.json();
        setStaff(Array.isArray(d.staff) ? d.staff : []);
      }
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
    try {
      const res = await fetch(`/api/v1/admin/complaints/${encodeURIComponent(id)}/resolve`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          is_verified: status === "WARNING_ISSUED" || status === "SUSPENDED",
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not resolve complaint.");
        return;
      }
      setComplaints((prev) => prev.map((x) => (x.id === id ? { ...x, status } : x)));
      showToast(
        body?.auto_suspended
          ? `Complaint resolved — tutor auto-suspended after reaching threshold.`
          : `Complaint updated to ${status.replace(/_/g, " ")}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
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

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Trust, Safety, Agencies &amp; Audit Log
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Complaints workflow, student abuse blacklist, agency oversight, platform staff, and immutable audit trail.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["COMPLAINTS", `Complaints (${complaints.length})`],
            ["BLACKLIST", `Blacklist (${blacklist.length})`],
            ["AGENCIES", `Agencies (${agencies.length})`],
            ["STAFF", `Staff (${staff.length})`],
            ["AUDIT", `Audit Log (${auditLogs.length})`],
          ] as Array<[Tab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              tab === key
                ? "bg-[var(--brand)] text-white border-[var(--brand)]"
                : "bg-white text-[var(--dark3)] border-[var(--border)]"
            }`}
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
                          {c.status.replace(/_/g, " ")}
                        </StatusBadge>
                      </div>
                      <span className="text-xs text-[var(--mid)]">
                        {String(c.created_at).slice(0, 10)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--dark3)]">{c.description}</p>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => resolveComplaint(c.id, "WARNING_ISSUED")}
                        className="gk-btn-primary text-xs py-1"
                      >
                        Issue Warning &amp; Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveComplaint(c.id, "SUSPENDED")}
                        className="gk-btn-outline text-xs py-1 border-[var(--red)]/30 text-[var(--red)]"
                      >
                        Suspend Tutor
                      </button>
                      <button
                        type="button"
                        onClick={() => resolveComplaint(c.id, "RESOLVED_NO_ACTION")}
                        className="gk-btn-outline text-xs py-1"
                      >
                        Dismiss
                      </button>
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
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Student Mobile</label>
                  <input
                    className="gk-input text-xs font-mono"
                    maxLength={10}
                    value={blMobile}
                    onChange={(e) => setBlMobile(e.target.value.replace(/\D/g, ""))}
                    placeholder="9XXXXXXXXX"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Abuse Reason</label>
                  <input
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
                              onClick={() => removeBlacklist(b)}
                              className="gk-btn-outline text-[11px] py-1 px-2"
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
                          </td>
                          <td className="py-3 px-4">
                            <div>{a.city_name || "—"}</div>
                            <div className="font-mono text-[11px] text-[var(--mid)]">{a.gst_number || "—"}</div>
                          </td>
                          <td className="py-3 px-4">
                            {a.tutors_count} /{" "}
                            <input
                              type="number"
                              min={1}
                              max={2000}
                              aria-label={`Tutor limit for ${a.agency_name}`}
                              className="gk-input w-16 py-0.5 px-1.5 text-xs inline-block"
                              value={a.tutor_limit ?? 20}
                              onChange={(e) =>
                                setAgencies((prev) =>
                                  prev.map((row) =>
                                    row.id === a.id ? { ...row, tutor_limit: Number(e.target.value) } : row
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="py-3 px-4">
                            <input
                              type="number"
                              min={1}
                              max={500}
                              aria-label={`Staff limit for ${a.agency_name}`}
                              className="gk-input w-16 py-0.5 px-1.5 text-xs inline-block"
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
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => updateAgencyLimits(a.id, a.staff_limit, a.tutor_limit ?? 20)}
                                className="gk-btn-outline text-[11px] py-1 px-2"
                              >
                                Save Limits
                              </button>
                              {a.user_id && (
                                <button
                                  type="button"
                                  onClick={() => deleteAccount(a.user_id!, `agency "${a.agency_name}"`)}
                                  className="gk-btn-outline text-[11px] py-1 px-2 border-[var(--red)]/30 text-[var(--red)]"
                                >
                                  Delete
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                </table>
              )}
            </div>
          )}

          {tab === "STAFF" && (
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
                      {staff.map((s) => (
                        <tr key={s.id}>
                          <td className="py-3 px-4">
                            <div className="font-semibold">{s.full_name}</div>
                            <div className="font-mono text-[11px] text-[var(--mid)]">{s.mobile}</div>
                          </td>
                          <td className="py-3 px-4">
                            {Array.isArray(s.modules) && s.modules.length > 0
                              ? s.modules.join(", ")
                              : "—"}
                          </td>
                          <td className="py-3 px-4">
                            <StatusBadge variant={s.account_status === "ACTIVE" ? "green" : "amber"}>
                              {s.account_status}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => deleteAccount(s.id, `staff "${s.full_name}"`)}
                              className="gk-btn-outline text-[11px] py-1 px-2 border-[var(--red)]/30 text-[var(--red)]"
                            >
                              Delete
                            </button>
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
