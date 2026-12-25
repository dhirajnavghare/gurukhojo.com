"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, Check, Clock, UserCog, X } from "lucide-react";
import { KpiCard } from "@/components/KpiCard";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

interface TutorAssignmentRow {
  assignment_id: string;
  lead_id: string;
  status: string;
  lead_status: string;
  subject_name: string;
  level_name: string;
  area_name: string;
  preferred_timing: string | null;
  budget_min: number | null;
  budget_max: number | null;
  assigned_at: string;
  contact_name: string | null;
  contact_mobile: string | null;
}

interface TutorProfileData {
  stream?: string | null;
  availability_status?: "AVAILABLE" | "BUSY";
  direct_access?: number;
  response_rate?: string | number;
  acceptance_rate?: string | number;
  profile_completeness?: number;
  lead_count_today?: number;
  lead_count_window?: number;
}

export default function TutorDashboardPage() {
  const { showToast } = useRole();
  const [profile, setProfile] = useState<TutorProfileData | null>(null);
  const [assignments, setAssignments] = useState<TutorAssignmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busySaving, setBusySaving] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [acceptedContact, setAcceptedContact] = useState<Record<string, { name: string; mobile: string }>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, leadsRes] = await Promise.all([
        fetch("/api/v1/tutor/profile", { credentials: "same-origin" }),
        fetch("/api/v1/tutor/leads", { credentials: "same-origin" }),
      ]);
      if (profRes.ok) {
        setProfile((await profRes.json()) as TutorProfileData);
      }
      if (!leadsRes.ok) {
        const errData = (await leadsRes.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not load assigned leads.");
        setAssignments([]);
      } else {
        const data = (await leadsRes.json()) as { assignments?: TutorAssignmentRow[] };
        setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
      }
    } catch {
      setError("Network error loading tutor dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [loadData]);

  const availability = profile?.availability_status ?? "AVAILABLE";

  const toggleAvail = async () => {
    const next = availability === "AVAILABLE" ? "BUSY" : "AVAILABLE";
    setBusySaving(true);
    try {
      const res = await fetch("/api/v1/tutor/availability", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ availability: next }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        showToast(errData.message || "Could not update availability.");
        return;
      }
      setProfile((p) => ({ ...(p ?? {}), availability_status: next }));
      showToast(
        next === "BUSY"
          ? "Marked BUSY (auto-clears after 24h)."
          : "Marked AVAILABLE for new matched leads."
      );
    } catch {
      showToast("Network error updating availability.");
    } finally {
      setBusySaving(false);
    }
  };

  const handleAccept = async (assignmentId: string) => {
    setActionLoadingId(assignmentId);
    try {
      const res = await fetch(`/api/v1/lead-assignments/${assignmentId}/accept`, {
        method: "POST",
        credentials: "same-origin",
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        contact?: { name: string; mobile: string };
      };
      if (!res.ok) {
        showToast(data.message || "Could not accept assignment.");
        await loadData();
        return;
      }
      if (data.contact) {
        setAcceptedContact((prev) => ({ ...prev, [assignmentId]: data.contact! }));
      }
      showToast("Lead accepted! Student contact details unlocked.");
      await loadData();
    } catch {
      showToast("Network error accepting assignment.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReject = async (assignmentId: string) => {
    setActionLoadingId(assignmentId);
    try {
      const res = await fetch(`/api/v1/lead-assignments/${assignmentId}/reject`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Declined from dashboard" }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        showToast(data.message || "Could not reject assignment.");
        return;
      }
      showToast("Lead rejected — rotated to the next eligible tutor.");
      await loadData();
    } catch {
      showToast("Network error rejecting assignment.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const activeOffer = assignments.find((a) => a.status === "ASSIGNED") ?? null;
  const remainingSec = activeOffer
    ? Math.max(0, Math.floor((new Date(activeOffer.assigned_at).getTime() + 30 * 60_000 - nowMs) / 1000))
    : 0;
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
  const ss = String(remainingSec % 60).padStart(2, "0");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--dark)]">Tutor Dashboard</h1>
          <p className="text-sm text-[var(--mid)]">
            {profile?.stream ? `${profile.stream} · ` : ""}
            Direct Access: {profile?.direct_access ? "Enabled" : "Standard Queue"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busySaving}
            onClick={() => void toggleAvail()}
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

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Response Rate" value={`${Number(profile?.response_rate ?? 0)}%`} sub="40% ranking weight" tone="green" />
        <KpiCard label="Acceptance Rate" value={`${Number(profile?.acceptance_rate ?? 0)}%`} sub="30% ranking weight" tone="brand" />
        <KpiCard label="Profile Complete" value={`${Number(profile?.profile_completeness ?? 0)}%`} sub="4-step wizard" tone="green" />
        <KpiCard label="Leads Today" value={`${Number(profile?.lead_count_today ?? 0)} / 20`} sub={`Window: ${Number(profile?.lead_count_window ?? 0)} / 3 per 60m`} tone="default" />
      </div>

      <div className="rounded-xl bg-[var(--amber-light)]/70 border border-[var(--amber)]/25 px-4 py-3 text-xs text-[var(--dark3)] flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
        <div>
          <strong>Fairness Rules:</strong> Ignoring 5 consecutive leads applies a temporary 7-day ranking penalty. Accounts inactive for 90 days pause new leads until your next sign-in.
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-[var(--red-light)] border border-[var(--red)]/25 px-4 py-3 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      {loading ? (
        <div className="gk-card p-8 text-center text-xs text-[var(--mid)]">Loading assigned leads…</div>
      ) : activeOffer ? (
        <div className="gk-card p-5 border-l-4 border-l-[var(--brand)] space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <StatusBadge variant="brand">ASSIGNED</StatusBadge>
              <h2 className="mt-1.5 text-lg font-bold text-[var(--dark)]">
                {activeOffer.subject_name} · {activeOffer.level_name} — {activeOffer.area_name}
              </h2>
              <p className="text-xs text-[var(--mid)] mt-0.5">
                {activeOffer.preferred_timing || "Timing flexible"}
                {activeOffer.budget_min !== null && activeOffer.budget_max !== null
                  ? ` · Budget: ₹${activeOffer.budget_min}–₹${activeOffer.budget_max}/mo`
                  : ""}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--brand-light)] border border-[var(--brand)]/25 px-4 py-2 text-center">
              <div className="text-[10px] font-bold uppercase text-[var(--brand)] flex items-center gap-1 justify-center">
                <Clock className="w-3 h-3" /> Response Timer
              </div>
              <div className="text-xl font-extrabold font-mono text-[var(--brand)]">
                {mm}:{ss}
              </div>
            </div>
          </div>

          <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 text-xs text-[var(--mid)]">
            <strong>Student Contact Hidden:</strong> Name and phone number are unlocked only after you accept this lead.
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={actionLoadingId === activeOffer.assignment_id}
              onClick={() => void handleAccept(activeOffer.assignment_id)}
              className="gk-btn-primary text-xs"
            >
              <Check className="w-3.5 h-3.5" />
              {actionLoadingId === activeOffer.assignment_id ? "Accepting…" : "Accept Lead"}
            </button>
            <button
              type="button"
              disabled={actionLoadingId === activeOffer.assignment_id}
              onClick={() => void handleReject(activeOffer.assignment_id)}
              className="gk-btn-outline text-xs border-[var(--red)]/30 text-[var(--red)]"
            >
              <X className="w-3.5 h-3.5" />
              Reject Lead
            </button>
          </div>
        </div>
      ) : (
        <div className="gk-card p-6 text-center text-xs text-[var(--mid)]">
          No pending lead offer right now. Keep your status <strong>Available</strong> and schedule updated.
        </div>
      )}

      <div className="gk-card p-5 space-y-3">
        <h2 className="text-sm font-bold text-[var(--dark)]">Assigned Lead History</h2>
        {assignments.length === 0 ? (
          <p className="text-xs text-[var(--mid)]">No leads assigned to your account yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                <tr>
                  <th className="py-2 px-3">Subject / Level</th>
                  <th className="py-2 px-3">Area</th>
                  <th className="py-2 px-3">Budget</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {assignments.map((item) => {
                  const localContact = acceptedContact[item.assignment_id];
                  const contactLabel =
                    item.contact_mobile
                      ? `${item.contact_name ?? ""} · ${item.contact_mobile}`
                      : localContact
                      ? `${localContact.name} · ${localContact.mobile}`
                      : "Hidden until accepted";
                  return (
                    <tr key={item.assignment_id}>
                      <td className="py-2.5 px-3 font-medium">
                        {item.subject_name} · {item.level_name}
                      </td>
                      <td className="py-2.5 px-3">{item.area_name}</td>
                      <td className="py-2.5 px-3">
                        {item.budget_min !== null && item.budget_max !== null
                          ? `₹${item.budget_min}–${item.budget_max}`
                          : "—"}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusBadge variant={leadStatusVariant(item.status as never)}>
                          {item.status}
                        </StatusBadge>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--mid)]">{contactLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
