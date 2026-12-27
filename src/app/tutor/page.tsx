"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CalendarClock, Check, Clock, UserCog, X } from "lucide-react";
import { KpiCard } from "@/components/KpiCard";
import { humanizeStatus, leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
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
  contact_email?: string | null;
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

interface TutorComplaintRow {
  id: string;
  category: string | null;
  description: string;
  tutor_response: string | null;
  status: string;
  created_at: string;
}

interface TutorWarningRow {
  id: string;
  note: string | null;
  issued_at: string;
}

export default function TutorDashboardPage() {
  const { showToast } = useRole();
  const [profile, setProfile] = useState<TutorProfileData | null>(null);
  const [assignments, setAssignments] = useState<TutorAssignmentRow[]>([]);
  const [complaints, setComplaints] = useState<TutorComplaintRow[]>([]);
  const [warnings, setWarnings] = useState<TutorWarningRow[]>([]);
  const [complaintDrafts, setComplaintDrafts] = useState<Record<string, string>>({});
  const [flagLeadId, setFlagLeadId] = useState<string | null>(null);
  const [flagCategory, setFlagCategory] = useState<"FAKE_CONTACT" | "SPAM_PRANK" | "ABUSIVE_COMMUNICATION">("FAKE_CONTACT");
  const [flagNote, setFlagNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busySaving, setBusySaving] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [acceptedContact, setAcceptedContact] = useState<Record<string, { name: string; mobile: string; email?: string | null }>>({});
  const [responseWindowMinutes, setResponseWindowMinutes] = useState(30);
  const [nowMs, setNowMs] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profRes, leadsRes, compRes] = await Promise.all([
        fetch("/api/v1/tutor/profile", { credentials: "same-origin" }),
        fetch("/api/v1/tutor/leads", { credentials: "same-origin" }),
        fetch("/api/v1/tutor/complaints", { credentials: "same-origin" }),
      ]);
      if (profRes.ok) {
        setProfile((await profRes.json()) as TutorProfileData);
      }
      if (compRes.ok) {
        const cd = (await compRes.json()) as {
          complaints?: TutorComplaintRow[];
          warnings?: TutorWarningRow[];
        };
        setComplaints(Array.isArray(cd.complaints) ? cd.complaints : []);
        setWarnings(Array.isArray(cd.warnings) ? cd.warnings : []);
      }
      if (!leadsRes.ok) {
        const errData = (await leadsRes.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not load assigned leads.");
        setAssignments([]);
      } else {
        const data = (await leadsRes.json()) as {
          assignments?: TutorAssignmentRow[];
          response_window_minutes?: number;
        };
        setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
        if (typeof data.response_window_minutes === "number" && data.response_window_minutes > 0) {
          setResponseWindowMinutes(data.response_window_minutes);
        }
      }
    } catch {
      setError("Network error loading tutor dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [loadData]);

  useEffect(() => {
    if (!flagLeadId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFlagLeadId(null);
        setFlagNote("");
        setFlagCategory("FAKE_CONTACT");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [flagLeadId]);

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
        contact?: { name: string; mobile: string; email?: string | null };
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
    if (!window.confirm("Reject this lead offer? It will be rotated to the next eligible tutor.")) {
      return;
    }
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

  const handleUpdateLeadStatus = async (
    leadId: string,
    status: "DEMO_SCHEDULED" | "CONVERTED" | "CLOSED"
  ) => {
    if (
      status === "CLOSED" &&
      !window.confirm("Close this lead? Main Admin will be notified and it can only be reopened within 7 days with student confirmation.")
    ) {
      return;
    }
    setActionLoadingId(leadId);
    try {
      const res = await fetch(`/api/v1/leads/${encodeURIComponent(leadId)}/status`, {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          close_reason: status === "CLOSED" ? "Closed by tutor from dashboard" : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        showToast(data.message || "Could not update lead status.");
        return;
      }
      showToast(`Lead updated to ${status.replace(/_/g, " ")}.`);
      await loadData();
    } catch {
      showToast("Network error updating lead status.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRespondComplaint = async (complaintId: string) => {
    const text = (complaintDrafts[complaintId] || "").trim();
    if (!text) return;
    setActionLoadingId(complaintId);
    try {
      const res = await fetch("/api/v1/tutor/complaints", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ complaint_id: complaintId, response: text }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        showToast(data.message || "Could not submit response.");
        return;
      }
      setComplaintDrafts((prev) => ({ ...prev, [complaintId]: "" }));
      showToast("Response submitted for Admin review.");
      await loadData();
    } catch {
      showToast("Network error submitting response.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleFlagLead = async () => {
    if (!flagLeadId) return;
    setActionLoadingId(flagLeadId);
    try {
      const res = await fetch(`/api/v1/tutor/leads/${encodeURIComponent(flagLeadId)}/flag`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: flagCategory, note: flagNote.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        showToast(data.message || "Could not flag lead.");
        return;
      }
      setFlagLeadId(null);
      setFlagNote("");
      showToast("Lead flagged & paused for Main Admin review.");
      await loadData();
    } catch {
      showToast("Network error flagging lead.");
    } finally {
      setActionLoadingId(null);
    }
  };

  const activeOffer =
    assignments.find((a) => a.status === "ASSIGNED" && a.lead_status === "ASSIGNED") ?? null;
  const remainingSec =
    activeOffer && nowMs > 0
      ? Math.max(
          0,
          Math.floor(
            (new Date(activeOffer.assigned_at).getTime() + responseWindowMinutes * 60_000 - nowMs) /
              1000
          )
        )
      : 0;
  const mm = String(Math.floor(remainingSec / 60)).padStart(2, "0");
  const ss = String(remainingSec % 60).padStart(2, "0");

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tutor Dashboard"
        description={
          <>
            {profile?.stream ? `${profile.stream} · ` : ""}
            Lead routing: {profile?.direct_access ? "Direct to you" : "Standard local queue"}
          </>
        }
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Tutor Dashboard" }]}
        actions={
          <>
            <button
              type="button"
              disabled={busySaving}
              onClick={() => void toggleAvail()}
              className={`min-h-[2.375rem] px-3.5 py-1.5 rounded-full text-xs font-bold border transition-colors cursor-pointer ${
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
          </>
        }
      />

      {profile && Number(profile.profile_completeness ?? 100) < 100 && (
        <div className="gk-card p-4 border-l-4 border-l-[var(--brand)] bg-[var(--brand-pale)] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-[var(--dark)]">
              Finish your profile to start receiving student enquiries ({Number(profile.profile_completeness ?? 0)}% done)
            </div>
            <p className="text-xs text-[var(--dark3)]">
              Complete all 4 steps and submit your documents for platform review.
            </p>
          </div>
          <Link href="/tutor/wizard" className="gk-btn-primary text-xs shrink-0">
            Complete Setup →
          </Link>
        </div>
      )}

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
              disabled={actionLoadingId === activeOffer.assignment_id || (nowMs > 0 && remainingSec === 0)}
              onClick={() => void handleAccept(activeOffer.assignment_id)}
              className="gk-btn-primary text-xs"
            >
              <Check className="w-3.5 h-3.5" />
              {nowMs > 0 && remainingSec === 0
                ? "Offer Expired"
                : actionLoadingId === activeOffer.assignment_id
                ? "Accepting…"
                : "Accept Lead"}
            </button>
            <button
              type="button"
              disabled={actionLoadingId === activeOffer.assignment_id || (nowMs > 0 && remainingSec === 0)}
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
        <h2 className="text-base font-bold text-[var(--dark)]">Assigned Lead History</h2>
        {assignments.length === 0 ? (
          <EmptyState
            icon={<Clock className="w-5 h-5" />}
            title="No enquiries assigned yet"
            description="Keep your status set to Available and update your busy schedule so local students can reach you."
            action={
              <Link href="/tutor/schedule" className="gk-btn-outline text-xs">
                Update Busy Schedule
              </Link>
            }
          />
        ) : (
          <>
            {/* Mobile card layout so tutors never wrestle with wide horizontal tables */}
            <div className="md:hidden space-y-3">
              {assignments.map((item) => {
                const localContact = acceptedContact[item.assignment_id];
                const revealMobile = item.contact_mobile || localContact?.mobile || "";
                const revealEmail = item.contact_email || localContact?.email || "";
                const revealName = item.contact_name || localContact?.name || "";
                const contactLabel =
                  revealMobile || revealEmail
                    ? `${revealName}${revealName ? " · " : ""}${revealMobile || revealEmail}`
                    : item.status === "ACCEPTED"
                    ? "Contact hidden by policy"
                    : "Hidden until accepted";
                const canDemo = item.status === "ACCEPTED" && item.lead_status === "ACCEPTED";
                const canConvert = item.status === "ACCEPTED" && (item.lead_status === "ACCEPTED" || item.lead_status === "DEMO_SCHEDULED");
                const canClose = item.status === "ACCEPTED" && (item.lead_status === "ACCEPTED" || item.lead_status === "DEMO_SCHEDULED");
                return (
                  <div key={`m-${item.assignment_id}`} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-[var(--dark)]">{item.subject_name} · {item.level_name}</div>
                        <div className="text-xs text-[var(--mid)]">
                          {item.area_name}
                          {item.budget_min !== null && item.budget_max !== null ? ` · ₹${item.budget_min}–${item.budget_max}` : ""}
                        </div>
                      </div>
                      <StatusBadge
                        variant={leadStatusVariant(
                          item.status === "REJECTED" || item.status === "TIMEOUT"
                            ? item.status
                            : item.lead_status || item.status
                        )}
                      >
                        {humanizeStatus(
                          item.status === "REJECTED" || item.status === "TIMEOUT"
                            ? item.status
                            : item.lead_status || item.status
                        )}
                      </StatusBadge>
                    </div>
                    <div className="text-xs text-[var(--dark3)]">
                      <strong>Contact:</strong> {contactLabel}
                    </div>
                    {(canDemo || canConvert || canClose || item.status === "ASSIGNED") && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {canDemo && (
                          <button type="button" disabled={actionLoadingId === item.lead_id} onClick={() => void handleUpdateLeadStatus(item.lead_id, "DEMO_SCHEDULED")} className="gk-btn-outline gk-btn-sm">Demo</button>
                        )}
                        {canConvert && (
                          <button type="button" disabled={actionLoadingId === item.lead_id} onClick={() => void handleUpdateLeadStatus(item.lead_id, "CONVERTED")} className="gk-btn-primary gk-btn-sm">Convert</button>
                        )}
                        {canClose && (
                          <button type="button" disabled={actionLoadingId === item.lead_id} onClick={() => void handleUpdateLeadStatus(item.lead_id, "CLOSED")} className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]">Close</button>
                        )}
                        {(item.status === "ASSIGNED" || item.status === "ACCEPTED") && (
                          <button type="button" onClick={() => setFlagLeadId(item.lead_id)} className="gk-btn-outline gk-btn-sm border-[var(--amber)]/40 text-[var(--amber)]">Flag Abuse</button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="gk-table">
                <thead>
                  <tr>
                    <th>Subject / Level</th>
                    <th>Area</th>
                    <th>Budget</th>
                    <th>Status</th>
                    <th>Contact</th>
                    <th>Progress</th>
                  </tr>
                </thead>
                <tbody>
                  {assignments.map((item) => {
                    const localContact = acceptedContact[item.assignment_id];
                    const revealMobile = item.contact_mobile || localContact?.mobile || "";
                    const revealEmail = item.contact_email || localContact?.email || "";
                    const revealName = item.contact_name || localContact?.name || "";
                    const contactLabel =
                      revealMobile || revealEmail
                        ? `${revealName}${revealName ? " · " : ""}${revealMobile || revealEmail}`
                        : item.status === "ACCEPTED"
                        ? "Contact hidden by policy"
                        : "Hidden until accepted";
                    const canDemo = item.status === "ACCEPTED" && item.lead_status === "ACCEPTED";
                    const canConvert = item.status === "ACCEPTED" && (item.lead_status === "ACCEPTED" || item.lead_status === "DEMO_SCHEDULED");
                    const canClose = item.status === "ACCEPTED" && (item.lead_status === "ACCEPTED" || item.lead_status === "DEMO_SCHEDULED");
                    return (
                      <tr key={item.assignment_id}>
                        <td className="font-medium">
                          {item.subject_name} · {item.level_name}
                        </td>
                        <td>{item.area_name}</td>
                        <td className="tabular-nums">
                          {item.budget_min !== null && item.budget_max !== null
                            ? `₹${item.budget_min}–${item.budget_max}`
                            : "—"}
                        </td>
                        <td>
                          <StatusBadge
                            variant={leadStatusVariant(
                              item.status === "REJECTED" || item.status === "TIMEOUT"
                                ? item.status
                                : item.lead_status || item.status
                            )}
                          >
                            {humanizeStatus(
                              item.status === "REJECTED" || item.status === "TIMEOUT"
                                ? item.status
                                : item.lead_status || item.status
                            )}
                          </StatusBadge>
                        </td>
                        <td className="text-[var(--mid)]">{contactLabel}</td>
                        <td>
                          {canDemo || canConvert || canClose ? (
                            <div className="flex flex-wrap gap-1.5">
                              {canDemo && (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === item.lead_id}
                                  onClick={() => void handleUpdateLeadStatus(item.lead_id, "DEMO_SCHEDULED")}
                                  className="gk-btn-outline gk-btn-sm"
                                >
                                  Demo
                                </button>
                              )}
                              {canConvert && (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === item.lead_id}
                                  onClick={() => void handleUpdateLeadStatus(item.lead_id, "CONVERTED")}
                                  className="gk-btn-primary gk-btn-sm"
                                >
                                  Convert
                                </button>
                              )}
                              {canClose && (
                                <button
                                  type="button"
                                  disabled={actionLoadingId === item.lead_id}
                                  onClick={() => void handleUpdateLeadStatus(item.lead_id, "CLOSED")}
                                  className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]"
                                >
                                  Close
                                </button>
                              )}
                              {(item.status === "ASSIGNED" || item.status === "ACCEPTED") && (
                                <button
                                  type="button"
                                  onClick={() => setFlagLeadId(item.lead_id)}
                                  className="gk-btn-outline gk-btn-sm border-[var(--amber)]/40 text-[var(--amber)]"
                                >
                                  Flag Abuse
                                </button>
                              )}
                            </div>
                          ) : item.status === "ASSIGNED" ? (
                            <button
                              type="button"
                              onClick={() => setFlagLeadId(item.lead_id)}
                              className="gk-btn-outline gk-btn-sm border-[var(--amber)]/40 text-[var(--amber)]"
                            >
                              Flag Abuse
                            </button>
                          ) : (
                            <span className="text-[var(--mid)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {(warnings.length > 0 || complaints.length > 0) && (
        <div className="gk-card p-5 space-y-4">
          <h2 className="text-sm font-bold text-[var(--dark)]">
            Warnings &amp; Complaints ({warnings.length} warning{warnings.length === 1 ? "" : "s"}, {complaints.length} complaint{complaints.length === 1 ? "" : "s"})
          </h2>
          {warnings.length > 0 && (
            <div className="space-y-2">
              {warnings.map((w) => (
                <div key={w.id} className="rounded-lg bg-[var(--amber-light)]/70 border border-[var(--amber)]/25 p-3 text-xs">
                  <strong>Warning ({String(w.issued_at).slice(0, 10)}):</strong> {w.note || "Platform warning issued."}
                </div>
              ))}
            </div>
          )}
          {complaints.map((c) => (
            <div key={c.id} className="rounded-lg border border-[var(--border)] p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark)]">{c.category || "Complaint"}</span>
                <StatusBadge variant={c.status === "OPEN" || c.status === "UNDER_REVIEW" ? "amber" : "green"}>
                  {c.status.replace(/_/g, " ")}
                </StatusBadge>
              </div>
              <p className="text-[var(--dark3)]">{c.description}</p>
              {c.tutor_response ? (
                <div className="rounded bg-[var(--surface)] px-2.5 py-1.5 text-[var(--mid)]">
                  <strong>Your response:</strong> {c.tutor_response}
                </div>
              ) : (
                <div className="flex gap-2">
                  <label htmlFor={`comp-resp-${c.id}`} className="sr-only">
                    Response to complaint
                  </label>
                  <input
                    id={`comp-resp-${c.id}`}
                    className="gk-input text-xs flex-1"
                    placeholder="Write your response for Admin review…"
                    value={complaintDrafts[c.id] || ""}
                    onChange={(e) => setComplaintDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))}
                  />
                  <button
                    type="button"
                    disabled={actionLoadingId === c.id || !(complaintDrafts[c.id] || "").trim()}
                    onClick={() => void handleRespondComplaint(c.id)}
                    className="gk-btn-primary text-xs px-4 shrink-0 disabled:opacity-50"
                  >
                    Respond
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {flagLeadId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="flag-lead-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="gk-card w-full max-w-md p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <h2 id="flag-lead-title" className="text-base font-bold text-[var(--dark)]">
                Flag Fraudulent or Abusive Lead
              </h2>
              <button
                type="button"
                aria-label="Close flag modal"
                onClick={() => {
                  setFlagLeadId(null);
                  setFlagNote("");
                  setFlagCategory("FAKE_CONTACT");
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--surface2)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--mid)]">
              This pauses the lead and sends it immediately to Main Admin review.
            </p>
            <div>
              <label htmlFor="flag-category" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Category
              </label>
              <select
                id="flag-category"
                className="gk-input text-xs"
                value={flagCategory}
                onChange={(e) => setFlagCategory(e.target.value as "FAKE_CONTACT" | "SPAM_PRANK" | "ABUSIVE_COMMUNICATION")}
              >
                <option value="FAKE_CONTACT">Fake or unreachable contact info</option>
                <option value="SPAM_PRANK">Spam or prank submission</option>
                <option value="ABUSIVE_COMMUNICATION">Abusive or threatening communication</option>
              </select>
            </div>
            <div>
              <label htmlFor="flag-note" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                Details (optional)
              </label>
              <textarea
                id="flag-note"
                className="gk-input min-h-[80px] text-xs"
                placeholder="Brief details for Main Admin (optional)"
                value={flagNote}
                onChange={(e) => setFlagNote(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setFlagLeadId(null);
                  setFlagNote("");
                  setFlagCategory("FAKE_CONTACT");
                }}
                className="gk-btn-outline text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoadingId === flagLeadId}
                onClick={() => void handleFlagLead()}
                className="gk-btn-primary text-xs"
              >
                Flag &amp; Pause Lead
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
