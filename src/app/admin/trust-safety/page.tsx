"use client";

import React, { useEffect, useState } from "react";
import { Plus, ShieldAlert } from "lucide-react";
import {
  MOCK_AGENCIES,
  MOCK_AUDIT_LOGS,
  MOCK_BLACKLIST,
  MOCK_COMPLAINTS,
  MOCK_STAFF,
} from "@/lib/mock-data";
import { accountStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

type Tab = "COMPLAINTS" | "BLACKLIST" | "AGENCIES" | "STAFF" | "AUDIT";

export default function AdminTrustSafetyPage() {
  const { showToast } = useRole();
  const [tab, setTab] = useState<Tab>("COMPLAINTS");
  const [complaints, setComplaints] = useState(MOCK_COMPLAINTS);
  const [blacklist, setBlacklist] = useState(MOCK_BLACKLIST);
  const [blMobile, setBlMobile] = useState("");
  const [blReason, setBlReason] = useState("");

  const [auditLogs, setAuditLogs] = useState(MOCK_AUDIT_LOGS);

  useEffect(() => {
    fetch("/api/v1/admin/blacklist", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.blacklist && data.blacklist.length > 0) {
          setBlacklist(data.blacklist);
        }
      })
      .catch(() => {});
    fetch("/api/v1/admin/audit-logs", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.logs && data.logs.length > 0) {
          setAuditLogs(
            data.logs.map((l: { id: string; actor_name?: string; actor_role?: string; action: string; entity_type?: string; entity_id?: string; new_value?: unknown; created_at: string }) => ({
              id: l.id,
              actor_name: l.actor_name || "System",
              actor_role: (l.actor_role || "MAIN_ADMIN") as typeof MOCK_AUDIT_LOGS[number]["actor_role"],
              action: l.action,
              entity_type: l.entity_type || "",
              entity_id: l.entity_id || "",
              summary: l.new_value ? JSON.stringify(l.new_value) : "",
              created_at: String(l.created_at),
            }))
          );
        }
      })
      .catch(() => {});
  }, []);

  const addBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[6-9]\d{9}$/.test(blMobile.trim()) || !blReason.trim()) return;
    const clean = blMobile.trim();
    const reason = blReason.trim();
    setBlacklist((prev) => [
      {
        id: `bl-${Date.now()}`,
        mobile: `+91 ${clean}`,
        reason,
        created_by: "Main Admin",
        created_at: new Date().toISOString().slice(0, 10),
      },
      ...prev,
    ]);
    setBlMobile("");
    setBlReason("");
    await fetch("/api/v1/admin/blacklist", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mobile: clean, reason }),
    }).catch(() => {});
    showToast("Mobile added to student_blacklist (enforced with HTTP 403 STUDENT_BLACKLISTED)");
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

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["COMPLAINTS", `Complaints (${complaints.length})`],
            ["BLACKLIST", `Blacklist (${blacklist.length})`],
            ["AGENCIES", `Agencies (${MOCK_AGENCIES.length})`],
            ["STAFF", `Staff (${MOCK_STAFF.length})`],
            ["AUDIT", "Immutable Audit Log"],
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

      {tab === "COMPLAINTS" && (
        <div className="space-y-3">
          {complaints.map((c) => (
            <div key={c.id} className="gk-card p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[var(--red)]" />
                  <span className="text-sm font-bold text-[var(--dark)]">
                    {c.tutor_name} — {c.category}
                  </span>
                  <StatusBadge variant={c.status === "UNDER_REVIEW" || c.status === "SUSPENDED" ? "red" : c.status === "WARNING_ISSUED" || c.status === "RESOLVED_NO_ACTION" ? "green" : "amber"}>
                    {c.status.replace(/_/g, " ")}
                  </StatusBadge>
                </div>
                <span className="text-xs text-[var(--mid)]">{c.created_at}</span>
              </div>
              <p className="text-xs text-[var(--dark3)]">{c.description}</p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setComplaints((prev) =>
                      prev.map((x) => (x.id === c.id ? { ...x, status: "WARNING_ISSUED" } : x))
                    );
                    showToast(`Complaint ${c.id} resolved with warning issued`);
                  }}
                  className="gk-btn-primary text-xs py-1"
                >
                  Issue Warning &amp; Resolve
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setComplaints((prev) =>
                      prev.map((x) => (x.id === c.id ? { ...x, status: "RESOLVED_NO_ACTION" } : x))
                    );
                    showToast(`Complaint ${c.id} dismissed`);
                  }}
                  className="gk-btn-outline text-xs py-1"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "BLACKLIST" && (
        <div className="space-y-4">
          <form onSubmit={addBlacklist} className="gk-card p-4 grid sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Student Mobile</label>
              <input className="gk-input text-xs font-mono" maxLength={10} value={blMobile} onChange={(e) => setBlMobile(e.target.value.replace(/\D/g, ""))} placeholder="9000012345" />
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Abuse Reason</label>
              <input className="gk-input text-xs" value={blReason} onChange={(e) => setBlReason(e.target.value)} placeholder="Confirmed spam / fake leads" />
            </div>
            <button type="submit" className="gk-btn-primary text-xs py-2">
              <Plus className="w-3.5 h-3.5" /> Blacklist Mobile
            </button>
          </form>

          <div className="gk-card overflow-x-auto">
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
                    <td className="py-3 px-4 text-[var(--mid)]">{b.created_at}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          setBlacklist((prev) => prev.filter((x) => x.id !== b.id));
                          const digits = b.mobile.replace(/\D/g, "").slice(-10);
                          fetch(`/api/v1/admin/blacklist?mobile=${digits}`, {
                            method: "DELETE",
                            credentials: "same-origin",
                          }).catch(() => {});
                          showToast(`Removed ${b.mobile} from blacklist`);
                        }}
                        className="gk-btn-outline text-[11px] py-1 px-2"
                      >
                        Unblacklist
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "AGENCIES" && (
        <div className="gk-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2.5 px-4">Agency</th>
                <th className="py-2.5 px-4">City / GSTIN</th>
                <th className="py-2.5 px-4">Tutors</th>
                <th className="py-2.5 px-4">Staff Limit</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {MOCK_AGENCIES.map((a) => (
                <tr key={a.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold">{a.agency_name}</div>
                    <div className="text-[var(--mid)]">{a.contact_person}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div>{a.city_name}</div>
                    <div className="font-mono text-[11px] text-[var(--mid)]">{a.gst_number}</div>
                  </td>
                  <td className="py-3 px-4">{a.tutors_count}</td>
                  <td className="py-3 px-4">{a.staff_used} / {a.staff_limit}</td>
                  <td className="py-3 px-4">
                    <StatusBadge variant={accountStatusVariant(a.account_status)}>
                      {a.account_status}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "STAFF" && (
        <div className="gk-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2.5 px-4">Staff</th>
                <th className="py-2.5 px-4">Scope</th>
                <th className="py-2.5 px-4">Modules</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {MOCK_STAFF.map((s) => (
                <tr key={s.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold">{s.full_name}</div>
                    <div className="font-mono text-[11px] text-[var(--mid)]">{s.mobile}</div>
                  </td>
                  <td className="py-3 px-4">{s.scope}{s.agency_name ? ` (${s.agency_name})` : ""}</td>
                  <td className="py-3 px-4">{s.modules.join(", ")}</td>
                  <td className="py-3 px-4">
                    <StatusBadge variant="green">{s.account_status}</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "AUDIT" && (
        <div className="gk-card overflow-x-auto">
          <div className="px-4 py-2.5 bg-[var(--surface)] border-b border-[var(--border)] text-[11px] text-[var(--mid)]">
            <strong>Immutable Read-Only Trail:</strong> No UPDATE or DELETE permitted on <code>audit_logs</code> (retained 12 months). Raw Aadhaar digits are never logged.
          </div>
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
        </div>
      )}
    </div>
  );
}
