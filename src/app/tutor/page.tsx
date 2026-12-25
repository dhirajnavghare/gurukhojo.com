"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  UserCog,
  X,
} from "lucide-react";
import { MOCK_LEADS } from "@/lib/mock-data";
import { KpiCard } from "@/components/KpiCard";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

export default function TutorDashboardPage() {
  const { showToast } = useRole();
  const [availability, setAvailability] = useState<"AVAILABLE" | "BUSY">("AVAILABLE");
  const [secondsLeft, setSecondsLeft] = useState(24 * 60 + 18);
  const [activeLeadState, setActiveLeadState] = useState<"ASSIGNED" | "ACCEPTED" | "REJECTED">("ASSIGNED");

  useEffect(() => {
    if (activeLeadState !== "ASSIGNED") return;
    const t = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [activeLeadState]);

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const ss = String(secondsLeft % 60).padStart(2, "0");

  const lead = MOCK_LEADS[0];

  const toggleAvail = () => {
    const next = availability === "AVAILABLE" ? "BUSY" : "AVAILABLE";
    setAvailability(next);
    fetch("/api/v1/tutor/availability", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ availability: next }),
    }).catch(() => {});
    showToast(
      next === "BUSY"
        ? "Marked BUSY (auto-clears after 24h via busy_expiry job)"
        : "Marked AVAILABLE — eligible for Round-Robin matching"
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">
            Tutor Dashboard
          </h1>
          <p className="text-sm text-[var(--mid)]">
            Priya Sharma · Physics · Dharampeth, Nagpur · Direct Access: Disabled (Agency Queue)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleAvail}
            className={`px-3.5 py-2 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
              availability === "AVAILABLE"
                ? "bg-[var(--green-light)] text-[var(--green)] border-[var(--green)]/30"
                : "bg-[var(--amber-light)] text-[var(--amber)] border-[var(--amber)]/30"
            }`}
          >
            ● {availability === "AVAILABLE" ? "Available" : "Busy (24h max)"} — Click to toggle
          </button>
          <Link href="/tutor/profile" className="gk-btn-outline text-xs">
            <UserCog className="w-3.5 h-3.5" /> Edit Profile
          </Link>
          <Link href="/tutor/schedule" className="gk-btn-outline text-xs">
            <CalendarClock className="w-3.5 h-3.5" /> Busy Schedule
          </Link>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Response Rate" value="96%" sub="40% ranking weight" tone="green" />
        <KpiCard label="Acceptance Rate" value="88%" sub="30% ranking weight" tone="brand" />
        <KpiCard label="Profile Complete" value="100%" sub="All 4 wizard steps" tone="green" />
        <KpiCard label="Leads Today" value="2 / 20" sub="Window: 1 / 3 per 60m" tone="default" />
      </div>

      {/* Guardrail Info Banner */}
      <div className="rounded-xl bg-[var(--amber-light)]/70 border border-[var(--amber)]/25 px-4 py-3 text-xs text-[var(--dark3)] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
        <div>
          <strong>Lead Engine Guardrails:</strong> Ignoring 5 consecutive leads triggers a 7-day 0.5× ranking penalty. Accounts inactive for 90 days are marked <code>is_inactive = true</code> (cleared automatically on next login).
        </div>
      </div>

      {/* Active Assigned Lead Alert */}
      <div className="gk-card p-5 border-l-4 border-l-[var(--brand)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <StatusBadge variant={activeLeadState === "ACCEPTED" ? "green" : activeLeadState === "REJECTED" ? "red" : "brand"}>
                {activeLeadState}
              </StatusBadge>
              <span className="text-xs font-mono text-[var(--mid)]">{lead.id}</span>
            </div>
            <h2 className="mt-1.5 text-lg font-bold text-[var(--dark)]">
              {lead.subject_name} · {lead.level_name} — {lead.area_name}, {lead.city_name}
            </h2>
            <p className="text-xs text-[var(--mid)] mt-0.5">
              {lead.preferred_mode} · {lead.preferred_timing} · Budget: ₹{lead.budget_min}–₹{lead.budget_max}/mo
            </p>
          </div>

          {activeLeadState === "ASSIGNED" && (
            <div className="rounded-xl bg-[var(--brand-light)] border border-[var(--brand)]/25 px-4 py-2 text-center">
              <div className="text-[10px] font-bold uppercase text-[var(--brand)] flex items-center gap-1 justify-center">
                <Clock className="w-3 h-3" /> Response Timer
              </div>
              <div className="text-xl font-extrabold font-mono text-[var(--brand)]">
                {mm}:{ss}
              </div>
            </div>
          )}
        </div>

        {/* Contact reveal rule */}
        <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 text-xs">
          {activeLeadState === "ACCEPTED" ? (
            <div className="text-[var(--green)] font-semibold">
              Student Contact Unlocked: {lead.student_name} · +91 98230 44551 (atomic accept_lead() succeeded; availability set to BUSY)
            </div>
          ) : (
            <div className="text-[var(--mid)]">
              <strong>Student Contact Hidden:</strong> Name and phone number are revealed only after you formally accept this lead (Invariant #10).
            </div>
          )}
        </div>

        {activeLeadState === "ASSIGNED" && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveLeadState("ACCEPTED");
                setAvailability("BUSY");
                showToast("Lead accepted! Student contact revealed & status set to BUSY.");
              }}
              className="gk-btn-primary text-xs"
            >
              <Check className="w-3.5 h-3.5" />
              Accept Lead (Atomic Claim)
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveLeadState("REJECTED");
                showToast("Lead rejected — Round-Robin advances to next eligible tutor.");
              }}
              className="gk-btn-outline text-xs border-[var(--red)]/30 text-[var(--red)]"
            >
              <X className="w-3.5 h-3.5" />
              Reject Lead
            </button>
          </div>
        )}
      </div>

      {/* Recent Leads Table */}
      <div className="gk-card p-5 space-y-3">
        <h2 className="text-sm font-bold text-[var(--dark)]">Assigned Lead History</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2 px-3">Lead</th>
                <th className="py-2 px-3">Subject / Level</th>
                <th className="py-2 px-3">Area</th>
                <th className="py-2 px-3">Budget</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {MOCK_LEADS.slice(0, 4).map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 px-3 font-mono">{item.id}</td>
                  <td className="py-2.5 px-3 font-medium">
                    {item.subject_name} · {item.level_name}
                  </td>
                  <td className="py-2.5 px-3">{item.area_name}</td>
                  <td className="py-2.5 px-3">
                    ₹{item.budget_min}–{item.budget_max}
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusBadge variant={leadStatusVariant(item.status)}>
                      {item.status}
                    </StatusBadge>
                  </td>
                  <td className="py-2.5 px-3 text-[var(--mid)]">
                    {item.student_mobile ?? "Hidden until accepted"}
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
