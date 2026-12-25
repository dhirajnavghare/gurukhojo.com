"use client";

import React, { useState } from "react";
import { UserPlus } from "lucide-react";
import { MOCK_STAFF } from "@/lib/mock-data";
import { StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

export default function AgencyStaffPage() {
  const { showToast } = useRole();
  const [staff, setStaff] = useState(MOCK_STAFF.filter((s) => s.scope === "AGENCY"));
  const [name, setName] = useState("");
  const [mobile, setMobile] = useState("");
  const staffLimit = 10;
  const currentUsed = 7 + staff.length;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentUsed >= staffLimit) {
      showToast("AGENCY_STAFF_LIMIT_REACHED");
      return;
    }
    if (!name.trim() || !/^[6-9]\d{9}$/.test(mobile.trim())) return;
    setStaff((prev) => [
      ...prev,
      {
        id: `st-${Date.now()}`,
        full_name: name.trim(),
        mobile: `+91 ${mobile.trim()}`,
        scope: "AGENCY",
        agency_name: "Bright Minds Academy",
        modules: ["Agency Lead Queue"],
        account_status: "ACTIVE",
        last_login_at: "Just now",
      },
    ]);
    setName("");
    setMobile("");
    showToast("Agency staff member added");
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">Agency Staff</h1>
          <p className="text-sm text-[var(--mid)]">
            Scoped strictly to Bright Minds Academy · Capped at limit set by Main Admin (§13.7).
          </p>
        </div>
        <StatusBadge variant={currentUsed >= staffLimit ? "red" : "purple"}>
          {currentUsed} / {staffLimit} staff used
        </StatusBadge>
      </div>

      <form onSubmit={handleAdd} className="gk-card p-5 grid sm:grid-cols-3 gap-3 items-end">
        <div>
          <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Full Name</label>
          <input className="gk-input text-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="Staff name" />
        </div>
        <div>
          <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Mobile</label>
          <input className="gk-input text-xs font-mono" maxLength={10} value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))} placeholder="9822001122" />
        </div>
        <button type="submit" disabled={currentUsed >= staffLimit} className="gk-btn-primary text-xs py-2">
          <UserPlus className="w-3.5 h-3.5" /> Add Agency Staff
        </button>
      </form>

      <div className="gk-card overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
            <tr>
              <th className="py-2.5 px-4">Name</th>
              <th className="py-2.5 px-4">Mobile</th>
              <th className="py-2.5 px-4">Modules</th>
              <th className="py-2.5 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {staff.map((m) => (
              <tr key={m.id}>
                <td className="py-3 px-4 font-semibold">{m.full_name}</td>
                <td className="py-3 px-4 font-mono">{m.mobile}</td>
                <td className="py-3 px-4">{m.modules.join(", ")}</td>
                <td className="py-3 px-4">
                  <StatusBadge variant="green">{m.account_status}</StatusBadge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
