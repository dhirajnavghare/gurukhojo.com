"use client";

import React, { useCallback, useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { humanizeStatus, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { useRole } from "@/lib/role-context";

interface AgencyStaffRow {
  id: string;
  full_name: string;
  mobile: string | null;
  email?: string | null;
  account_status: string;
  last_login_at: string | null;
}

// Tutor ID/educational documents are platform-admin only (§16.1).
const MODULE_OPTIONS = ["TUTOR_LEADS", "COMPLAINT_MGMT"];

export default function AgencyStaffPage() {
  const { role, showToast } = useRole();
  const canAddStaff = role === "AGENCY_ADMIN" || role === "MAIN_ADMIN";
  const [staff, setStaff] = useState<AgencyStaffRow[]>([]);
  const [staffUsed, setStaffUsed] = useState(0);
  const [staffLimit, setStaffLimit] = useState(5);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [modules, setModules] = useState<string[]>(["TUTOR_LEADS"]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/agency/staff", { credentials: "same-origin" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Unable to load agency staff.");
        return;
      }
      setStaff(Array.isArray(body?.staff) ? body.staff : []);
      setStaffUsed(Number(body?.staff_used ?? 0));
      setStaffLimit(Number(body?.staff_limit ?? 5));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load staff.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const toggleModule = (mod: string) => {
    setModules((prev) =>
      prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod]
    );
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (staffUsed >= staffLimit) {
      setError("AGENCY_STAFF_LIMIT_REACHED: Maximum staff limit reached.");
      return;
    }
    const cleanMobile = mobile.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!name.trim() || (!cleanMobile && !cleanEmail)) {
      setError("Enter a full name and at least one of email address or 10-digit mobile number.");
      return;
    }
    if (cleanMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
      setError("Mobile must be a valid 10-digit Indian mobile number.");
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/agency/staff", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: name.trim(),
          email: cleanEmail || undefined,
          mobile: cleanMobile || undefined,
          modules,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not add agency staff.");
        return;
      }
      setName("");
      setEmail("");
      setMobile("");
      showToast("Agency staff member added.");
      await loadStaff();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Agency Staff"
        description="Scoped strictly to your agency and capped at the staff limit set by Main Admin."
        breadcrumbs={[
          { label: "Agency Console", href: "/agency" },
          { label: "Agency Staff" },
        ]}
        badge={
          <StatusBadge variant={staffUsed >= staffLimit ? "red" : "purple"}>
            {staffUsed} / {staffLimit} staff used
          </StatusBadge>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      {canAddStaff && (
      <form onSubmit={handleAdd} className="gk-card p-5 space-y-3">
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="agency-staff-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Full Name</label>
            <input
              id="agency-staff-name"
              className="gk-input text-xs"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Staff name"
            />
          </div>
          <div>
            <label htmlFor="agency-staff-email" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Email</label>
            <input
              id="agency-staff-email"
              type="email"
              className="gk-input text-xs"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@example.com"
            />
          </div>
          <div>
            <label htmlFor="agency-staff-mobile" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Mobile (optional)</label>
            <input
              id="agency-staff-mobile"
              className="gk-input text-xs font-mono"
              maxLength={10}
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
              placeholder="9XXXXXXXXX"
            />
          </div>
          <button
            type="submit"
            disabled={submitting || staffUsed >= staffLimit}
            className="gk-btn-primary text-xs py-2"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {submitting ? "Adding…" : "Add Agency Staff"}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[var(--dark3)]">Permissions:</span>
          {MODULE_OPTIONS.map((mod) => (
            <label key={mod} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={modules.includes(mod)}
                onChange={() => toggleModule(mod)}
              />
              <span>{humanizeStatus(mod)}</span>
            </label>
          ))}
        </div>
      </form>
      )}

      <div className="gk-card overflow-x-auto">
        {loading ? (
          <div className="p-6 text-center text-xs text-[var(--mid)]">Loading staff…</div>
        ) : staff.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--mid)]">No agency staff added yet.</div>
        ) : (
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2.5 px-4">Name</th>
                <th className="py-2.5 px-4">Contact</th>
                <th className="py-2.5 px-4">Last Login</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {staff.map((m) => (
                <tr key={m.id}>
                  <td className="py-3 px-4 font-semibold">{m.full_name}</td>
                  <td className="py-3 px-4 font-mono">{m.email || m.mobile || "—"}</td>
                  <td className="py-3 px-4 text-[var(--mid)]">
                    {m.last_login_at ? String(m.last_login_at).slice(0, 10) : "Never"}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge variant={m.account_status === "ACTIVE" ? "green" : "amber"}>
                      {humanizeStatus(m.account_status)}
                    </StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
