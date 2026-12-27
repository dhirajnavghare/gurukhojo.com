"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, Clock } from "lucide-react";
import { KpiCard } from "@/components/KpiCard";
import { humanizeStatus, leadStatusVariant, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import type { LeadStatus } from "@/lib/types";

interface AdminLeadAlert {
  id: string;
  subject_name: string;
  level_name: string;
  area_name: string;
  status: LeadStatus;
  assigned_tutor_name: string | null;
  admin_notes: string | null;
  stale_flagged_at: string | null;
}

const PIPELINE_META = [
  { label: "Unassigned", key: "UNASSIGNED", color: "#B45309" },
  { label: "Assigned", key: "ASSIGNED", color: "#B84400" },
  { label: "Accepted", key: "ACCEPTED", color: "#1D4ED8" },
  { label: "Demo Scheduled", key: "DEMO_SCHEDULED", color: "#6D28D9" },
  { label: "Converted", key: "CONVERTED", color: "#0F6E56" },
  { label: "Closed", key: "CLOSED", color: "#78716C" },
];

interface FairnessStats {
  tutors_assigned_30d: number;
  total_assignments_30d: number;
  avg_per_tutor: number;
  min_per_tutor: number;
  max_per_tutor: number;
  max_to_avg_ratio: number;
  tutors_in_cooldown?: number;
  timeouts_30d?: number;
  admin_reassignments_30d?: number;
  per_tutor?: Array<{
    tutor_id: string;
    tutor_name: string;
    cnt_7d: number;
    cnt_30d: number;
  }>;
  waitlisted_by_subject_pincode?: Array<{
    subject_name: string;
    pincode: string;
    waitlisted_count: number;
  }>;
}

interface CityMetricRow {
  id: string;
  city_name: string;
  is_active: number | boolean;
  active_tutors: number;
  total_leads?: number;
  open_leads: number;
  converted_leads?: number;
  conversion_rate?: number | null;
}

interface AgencyMetricRow {
  id: string;
  agency_name: string;
  tutors_count: number;
  total_leads?: number;
  open_leads: number;
  converted_leads: number;
  conversion_rate?: number | null;
}

interface LatencySummary {
  samples: number;
  avg_ms: number | null;
  p95_ms: number | null;
  max_ms: number | null;
}

interface SystemHealth {
  db_ping_ms: number | null;
  latency: {
    search_api: LatencySummary;
    db: LatencySummary;
  };
  lead_assignment: {
    assigned_leads_30d: number;
    avg_seconds: number | null;
    max_seconds: number | null;
  };
  otp_delivery: {
    attempts: number;
    delivered: number;
    failed: number;
    success_rate_pct: number | null;
  };
  sms_delivery: {
    sent_30d: number;
    failed_30d: number;
    rate_pct: number | null;
  };
  email_delivery: {
    sent_30d: number;
    failed_30d: number;
    rate_pct: number | null;
  };
  job_queue: {
    notification_pending: number;
    unassigned_pending_leads: number;
    total_depth: number;
  };
  clamav_queue: {
    pending_docs: number;
    oldest_age_seconds: number;
  };
  cache: {
    size: number;
    maxEntries: number;
    hits?: number;
    misses?: number;
    hit_rate_pct?: number | null;
    search_hits?: number;
    search_misses?: number;
    search_hit_rate_pct?: number | null;
  };
  providers: {
    sms_configured: boolean;
    smtp_configured: boolean;
    clamav_configured: boolean;
  };
}

export default function AdminDashboardPage() {
  const [activeTutors, setActiveTutors] = useState(0);
  const [pendingVer, setPendingVer] = useState(0);
  const [redactionCnt, setRedactionCnt] = useState(0);
  const [openLeadsCount, setOpenLeadsCount] = useState<number | null>(null);
  const [avgRespMins, setAvgRespMins] = useState(0);
  const [avgRespRate, setAvgRespRate] = useState(0);
  const [avgAccRate, setAvgAccRate] = useState(0);
  const [complaintTotal, setComplaintTotal] = useState(0);
  const [complaintResolved, setComplaintResolved] = useState(0);
  const [complaintResRate, setComplaintResRate] = useState(100);
  const [expiredSlaCount, setExpiredSlaCount] = useState(0);
  const [cityMetrics, setCityMetrics] = useState<CityMetricRow[]>([]);
  const [agencyMetrics, setAgencyMetrics] = useState<AgencyMetricRow[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  const [fairness, setFairness] = useState<FairnessStats>({
    tutors_assigned_30d: 0,
    total_assignments_30d: 0,
    avg_per_tutor: 0,
    min_per_tutor: 0,
    max_per_tutor: 0,
    max_to_avg_ratio: 1,
  });
  const [pipeline, setPipeline] = useState(
    PIPELINE_META.map((m) => ({ ...m, count: 0, pct: 0 }))
  );
  const [escalated, setEscalated] = useState<AdminLeadAlert[]>([]);
  const [stale, setStale] = useState<AdminLeadAlert[]>([]);
  const [source, setSource] = useState<string>("loading");
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = React.useCallback(() => {
    setSource("loading");
    setError(null);
    Promise.all([
      fetch("/api/v1/admin/kpi", { credentials: "same-origin" }),
      fetch("/api/v1/admin/leads?limit=50", { credentials: "same-origin" }),
    ])
      .then(async ([kpiRes, leadsRes]) => {
        if (kpiRes.ok) {
          const data = await kpiRes.json();
          setSource(data.source || "mysql");
          setActiveTutors(Number(data.active_tutors ?? 0));
          setPendingVer(Number(data.pending_verification ?? 0));
          setRedactionCnt(Number(data.manual_redaction_pending ?? 0));
          setOpenLeadsCount(
            data.open_leads === undefined || data.open_leads === null ? null : Number(data.open_leads)
          );
          setAvgRespMins(Number(data.avg_response_time_minutes ?? 0));
          setAvgRespRate(Number(data.avg_response_rate ?? 0));
          setAvgAccRate(Number(data.avg_acceptance_rate ?? 0));
          setComplaintTotal(Number(data.complaint_total ?? 0));
          setComplaintResolved(Number(data.complaint_resolved ?? 0));
          setComplaintResRate(Number(data.complaint_resolution_rate ?? 100));
          if (data.fairness) setFairness(data.fairness as FairnessStats);
          if (Array.isArray(data.city_metrics)) setCityMetrics(data.city_metrics);
          if (Array.isArray(data.agency_metrics)) setAgencyMetrics(data.agency_metrics);
          if (data.system_health) setSystemHealth(data.system_health as SystemHealth);
          const map = data.pipeline || {};
          setExpiredSlaCount(Number(map.EXPIRED_SLA ?? 0));
          const maxVal = Math.max(1, ...PIPELINE_META.map((b) => Number(map[b.key] ?? 0)));
          setPipeline(
            PIPELINE_META.map((b) => {
              const count = Number(map[b.key] ?? 0);
              return { ...b, count, pct: count > 0 ? Math.round((count / maxVal) * 100) : 0 };
            })
          );
        } else {
          setSource("error");
          const body = await kpiRes.json().catch(() => null);
          setError(body?.message || "Unable to load KPI metrics.");
        }

        if (leadsRes.ok) {
          const ld = await leadsRes.json();
          const rows: Array<AdminLeadAlert & { escalated_at?: string | null; status?: string }> = Array.isArray(ld.leads) ? ld.leads : [];
          setEscalated(
            rows.filter(
              (r) =>
                Boolean(r.escalated_at) &&
                (!r.status || r.status === "UNASSIGNED" || r.status === "ASSIGNED")
            )
          );
          setStale(rows.filter((r) => Boolean(r.stale_flagged_at)));
        } else {
          const lBody = await leadsRes.json().catch(() => null);
          setError((prev) => prev || lBody?.message || "Unable to load lead alert queues.");
        }
      })
      .catch(() => {
        setSource("error");
        setError("Failed to reach admin endpoints.");
      });
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const totalPipeline = pipeline.reduce((sum, p) => sum + p.count, 0);
  const derivedOpenLeads =
    openLeadsCount ??
    pipeline
      .filter((p) => ["UNASSIGNED", "ASSIGNED", "ACCEPTED", "DEMO_SCHEDULED"].includes(p.key))
      .reduce((sum, p) => sum + p.count, 0);

  const healthBadge = (
    state: "ok" | "warn" | "alert" | "na",
    label: string
  ) => (
    <StatusBadge
      variant={state === "ok" ? "green" : state === "alert" ? "red" : state === "warn" ? "amber" : "gray"}
    >
      {label}
    </StatusBadge>
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admin KPI Dashboard"
        description="Real-time operational governance across tutors, enquiries, verification, and platform health (IST)."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Admin Dashboard" }]}
        badge={
          <StatusBadge variant={source === "mysql" ? "green" : "amber"}>
            {source === "mysql" ? "Live MySQL" : source === "loading" ? "Loading…" : "Unavailable"}
          </StatusBadge>
        }
        actions={
          <>
            <Link href="/admin/verification" className="gk-btn-outline text-xs">
              Verification Queue ({pendingVer})
            </Link>
            <Link href="/admin/leads" className="gk-btn-primary text-xs">
              Lead Pipeline <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </>
        }
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="gk-btn-outline gk-btn-sm shrink-0 border-[var(--red)]/30 text-[var(--red)]"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Active Verified Tutors" value={activeTutors} sub="Live database count" tone="green" />
        <KpiCard label="Verification Queue" value={pendingVer} sub={`${redactionCnt} awaiting manual redaction`} tone="brand" />
        <KpiCard label="Open Leads" value={derivedOpenLeads} sub={`${totalPipeline} total${expiredSlaCount > 0 ? ` · ${expiredSlaCount} SLA expired` : ""}`} tone="amber" />
        <KpiCard label="Converted Leads" value={pipeline.find((p) => p.key === "CONVERTED")?.count ?? 0} sub="Tracked lifecycle total" tone="green" />
      </div>

      {/* Tutor Performance & Complaint Health */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Avg Response Time" value={`${avgRespMins}m`} sub="Last 30 days" tone="brand" />
        <KpiCard label="Avg Response Rate" value={`${avgRespRate}%`} sub="90d avg (neutral 50% if <5 leads)" tone="green" />
        <KpiCard label="Avg Acceptance Rate" value={`${avgAccRate}%`} sub="90d avg (neutral 50% if <5 leads)" tone="green" />
        <KpiCard
          label="Complaints / Resolved"
          value={`${complaintTotal} / ${complaintResRate}%`}
          sub={`${complaintResolved} resolved`}
          tone={complaintResRate < 80 && complaintTotal > 0 ? "amber" : "default"}
        />
      </div>

      {/* Escalation & Stale Alerts */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="gk-card p-5 border-l-4 border-l-[var(--red)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--dark)] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-[var(--red)]" />
              4-Hour Escalated Leads ({escalated.length})
            </h2>
            <Link href="/admin/leads" className="text-xs font-semibold text-[var(--brand)] hover:underline">
              Override →
            </Link>
          </div>
          {escalated.length === 0 ? (
            <div className="text-xs text-[var(--mid)]">No escalated leads right now.</div>
          ) : (
            escalated.slice(0, 5).map((l) => (
              <div key={l.id} className="rounded-lg bg-[var(--red-light)]/50 border border-[var(--red)]/15 p-3 text-xs flex justify-between gap-2">
                <div>
                  <div className="font-bold text-[var(--dark)]">
                    {l.id}: {l.subject_name} ({l.level_name})
                  </div>
                  <div className="text-[var(--mid)]">{l.area_name} · Waiting over 4 hours · Needs attention</div>
                </div>
                <StatusBadge variant="red">{humanizeStatus(l.status)}</StatusBadge>
              </div>
            ))
          )}
        </div>

        <div className="gk-card p-5 border-l-4 border-l-[var(--amber)] space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--dark)] flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[var(--amber)]" />
              72-Hour Stagnant Accepted ({stale.length})
            </h2>
            <Link href="/admin/leads" className="text-xs font-semibold text-[var(--brand)] hover:underline">
              Inspect →
            </Link>
          </div>
          {stale.length === 0 ? (
            <div className="text-xs text-[var(--mid)]">No stagnant accepted leads.</div>
          ) : (
            stale.slice(0, 5).map((l) => (
              <div key={l.id} className="rounded-lg bg-[var(--amber-light)]/50 border border-[var(--amber)]/20 p-3 text-xs flex justify-between gap-2">
                <div>
                  <div className="font-bold text-[var(--dark)]">
                    {l.id}: {l.subject_name} → {l.assigned_tutor_name || "Unassigned"}
                  </div>
                  <div className="text-[var(--mid)]">{l.area_name}</div>
                </div>
                <StatusBadge variant={leadStatusVariant(l.status)}>{humanizeStatus(l.status)}</StatusBadge>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Pipeline Distribution Bar Chart */}
      <div className="gk-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--dark)]">
            Lead Lifecycle Distribution ({totalPipeline} Leads)
          </h2>
          <span className="text-xs text-[var(--mid)] inline-flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--green)]" />
            Fairness (30d): {fairness.tutors_assigned_30d} tutors · min {fairness.min_per_tutor} / avg {fairness.avg_per_tutor} / max {fairness.max_per_tutor} (ratio {fairness.max_to_avg_ratio}×)
          </span>
        </div>
        <div className="space-y-3">
          {pipeline.map((bar) => (
            <div key={bar.label} className="space-y-1">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-[var(--dark3)]">{bar.label}</span>
                <span className="text-[var(--dark)]">{bar.count}</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-[var(--surface2)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${bar.pct}%`, backgroundColor: bar.color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Lead Assignment Distribution Monitor (§15.4.4) */}
      <div className="gk-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[var(--dark)]">
            Lead Assignment Distribution Monitor
          </h2>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <StatusBadge variant={(fairness.tutors_in_cooldown ?? 0) > 0 ? "amber" : "green"}>
              In Cooldown: {fairness.tutors_in_cooldown ?? 0}
            </StatusBadge>
            <StatusBadge variant={(fairness.timeouts_30d ?? 0) > 0 ? "amber" : "gray"}>
              30m Timeouts (30d): {fairness.timeouts_30d ?? 0}
            </StatusBadge>
            <StatusBadge variant="blue">
              Admin Reassigned (30d): {fairness.admin_reassignments_30d ?? 0}
            </StatusBadge>
          </div>
        </div>
        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <div className="font-semibold text-[var(--dark3)]">
              Assignments per Tutor (7d / 30d)
            </div>
            {(fairness.per_tutor ?? []).length === 0 ? (
              <div className="text-[var(--mid)]">No lead assignments recorded in last 30 days.</div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {(fairness.per_tutor ?? []).map((t) => (
                  <div key={t.tutor_id} className="py-1.5 flex justify-between gap-2">
                    <span className="font-medium text-[var(--dark)] truncate">{t.tutor_name}</span>
                    <span className="font-mono text-[var(--mid)] shrink-0">
                      {t.cnt_7d} / {t.cnt_30d}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-[var(--dark3)]">
              Waitlisted Tutors by Subject / Pincode
            </div>
            {(fairness.waitlisted_by_subject_pincode ?? []).length === 0 ? (
              <div className="text-[var(--mid)]">No tutors currently waitlisted.</div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {(fairness.waitlisted_by_subject_pincode ?? []).map((w) => (
                  <div key={`${w.subject_name}-${w.pincode}`} className="py-1.5 flex justify-between gap-2">
                    <span className="font-medium text-[var(--dark)]">
                      {w.subject_name} · <span className="font-mono">{w.pincode}</span>
                    </span>
                    <StatusBadge variant="amber">{w.waitlisted_count}</StatusBadge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* City & Agency Breakdown */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="gk-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--dark)]">City Metrics</h2>
            <Link href="/admin/governance" className="text-xs font-semibold text-[var(--brand)] hover:underline">
              Manage Cities →
            </Link>
          </div>
          {cityMetrics.length === 0 ? (
            <div className="text-xs text-[var(--mid)]">No cities configured yet.</div>
          ) : (
            <div className="divide-y divide-[var(--border)] text-xs">
              {cityMetrics.map((c) => (
                <div key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--dark)]">{c.city_name}</span>
                    <StatusBadge variant={Boolean(c.is_active) ? "green" : "gray"}>
                      {Boolean(c.is_active) ? "Active" : "Paused"}
                    </StatusBadge>
                  </div>
                  <span className="text-[var(--mid)] sm:text-right">
                    {c.active_tutors} tutors · {c.open_leads} open · {c.converted_leads ?? 0}/{c.total_leads ?? 0} converted{" "}
                    <span className="font-semibold text-[var(--dark)]">
                      ({c.conversion_rate === null || c.conversion_rate === undefined ? "—" : `${c.conversion_rate}%`})
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="gk-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--dark)]">Agency Metrics</h2>
            <Link href="/admin/trust-safety" className="text-xs font-semibold text-[var(--brand)] hover:underline">
              Manage Agencies →
            </Link>
          </div>
          {agencyMetrics.length === 0 ? (
            <div className="text-xs text-[var(--mid)]">No agencies registered yet.</div>
          ) : (
            <div className="divide-y divide-[var(--border)] text-xs">
              {agencyMetrics.map((a) => (
                <div key={a.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--dark)]">{a.agency_name}</span>
                  <span className="text-[var(--mid)] sm:text-right">
                    {a.tutors_count} tutors · {a.open_leads} open · {a.converted_leads}/{a.total_leads ?? a.open_leads + a.converted_leads} converted{" "}
                    <span className="font-semibold text-[var(--dark)]">
                      ({a.conversion_rate === null || a.conversion_rate === undefined ? "—" : `${a.conversion_rate}%`})
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Platform Health (§15.6) */}
      {systemHealth && (
        <div className="gk-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--dark)] flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-[var(--brand)]" />
              Platform Health &amp; Thresholds
            </h2>
            <span className="text-xs text-[var(--mid)]">
              Lightweight single-server checks (no external metrics server)
            </span>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">Search API p95</span>
                {systemHealth.latency.search_api.p95_ms === null
                  ? healthBadge("na", "Warming")
                  : systemHealth.latency.search_api.p95_ms > 1000
                  ? healthBadge("alert", "Alert >1s")
                  : systemHealth.latency.search_api.p95_ms > 300
                  ? healthBadge("warn", "Watch")
                  : healthBadge("ok", "OK")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.latency.search_api.p95_ms === null
                  ? "—"
                  : `${systemHealth.latency.search_api.p95_ms} ms`}
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                Target &lt;300ms · alert &gt;1s ({systemHealth.latency.search_api.samples} samples, this worker)
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">DB Query Latency</span>
                {systemHealth.db_ping_ms === null
                  ? healthBadge("na", "N/A")
                  : systemHealth.db_ping_ms > 500 || (systemHealth.latency.db.max_ms ?? 0) > 500
                  ? healthBadge("alert", "Alert >500ms")
                  : (systemHealth.latency.db.p95_ms ?? systemHealth.db_ping_ms) > 50
                  ? healthBadge("warn", "Watch")
                  : healthBadge("ok", "OK")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.db_ping_ms === null ? "—" : `${systemHealth.db_ping_ms} ms`}
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                Ping now · p95 {systemHealth.latency.db.p95_ms ?? "—"}ms (target &lt;50ms, alert &gt;500ms)
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">Lead Assignment Time</span>
                {systemHealth.lead_assignment.avg_seconds === null
                  ? healthBadge("na", "No leads")
                  : systemHealth.lead_assignment.avg_seconds > 5
                  ? healthBadge("alert", "Slow")
                  : healthBadge("ok", "OK")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.lead_assignment.avg_seconds === null
                  ? "—"
                  : `${systemHealth.lead_assignment.avg_seconds}s`}
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                Target &lt;5s · max {systemHealth.lead_assignment.max_seconds ?? "—"}s ({systemHealth.lead_assignment.assigned_leads_30d} leads, 30d)
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">OTP Delivery Rate</span>
                {systemHealth.otp_delivery.success_rate_pct === null
                  ? healthBadge("na", "No OTPs")
                  : systemHealth.otp_delivery.success_rate_pct < 95
                  ? healthBadge("alert", "Alert <95%")
                  : systemHealth.otp_delivery.success_rate_pct < 98
                  ? healthBadge("warn", "Watch")
                  : healthBadge("ok", "OK")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.otp_delivery.success_rate_pct === null
                  ? "—"
                  : `${systemHealth.otp_delivery.success_rate_pct}%`}
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                {systemHealth.otp_delivery.delivered}/{systemHealth.otp_delivery.attempts} sent (target &gt;98%, this worker)
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">SMS Delivery (MSG91)</span>
                {!systemHealth.providers.sms_configured
                  ? healthBadge("na", "Not set")
                  : systemHealth.sms_delivery.rate_pct === null
                  ? healthBadge("na", "0 sent")
                  : systemHealth.sms_delivery.rate_pct < 90
                  ? healthBadge("alert", "Alert <90%")
                  : systemHealth.sms_delivery.rate_pct < 97
                  ? healthBadge("warn", "Watch")
                  : healthBadge("ok", "OK")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.sms_delivery.rate_pct === null
                  ? "—"
                  : `${systemHealth.sms_delivery.rate_pct}%`}
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                {systemHealth.sms_delivery.sent_30d} sent / {systemHealth.sms_delivery.failed_30d} failed (30d)
                {systemHealth.email_delivery.sent_30d + systemHealth.email_delivery.failed_30d > 0
                  ? ` · Email: ${systemHealth.email_delivery.rate_pct ?? "—"}%`
                  : ""}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">Job Queue Depth</span>
                {systemHealth.job_queue.total_depth > 1000
                  ? healthBadge("alert", "Alert >1k")
                  : systemHealth.job_queue.total_depth > 250
                  ? healthBadge("warn", "Watch")
                  : healthBadge("ok", "OK")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.job_queue.total_depth}
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                {systemHealth.job_queue.notification_pending} notif retries + {systemHealth.job_queue.unassigned_pending_leads} pending leads
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">Virus Scan (ClamAV)</span>
                {systemHealth.clamav_queue.pending_docs > 50 ||
                systemHealth.clamav_queue.oldest_age_seconds > 60
                  ? healthBadge(
                      systemHealth.providers.clamav_configured ? "alert" : "warn",
                      systemHealth.providers.clamav_configured ? "Backlog" : "Manual queue"
                    )
                  : healthBadge("ok", systemHealth.providers.clamav_configured ? "OK" : "Manual")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.clamav_queue.pending_docs} pending
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                {systemHealth.providers.clamav_configured
                  ? `Oldest ${systemHealth.clamav_queue.oldest_age_seconds}s · alert >50 or >60s`
                  : `Automated virus scanner off · oldest ${systemHealth.clamav_queue.oldest_age_seconds}s`}
              </div>
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--dark3)]">Search Cache Hit Rate</span>
                {systemHealth.cache.search_hit_rate_pct === null ||
                systemHealth.cache.search_hit_rate_pct === undefined
                  ? healthBadge("na", "Warming")
                  : systemHealth.cache.search_hit_rate_pct < 50
                  ? healthBadge("alert", "Low")
                  : systemHealth.cache.search_hit_rate_pct < 80
                  ? healthBadge("warn", "Below 80%")
                  : healthBadge("ok", "OK")}
              </div>
              <div className="text-base font-bold text-[var(--dark)]">
                {systemHealth.cache.search_hit_rate_pct === null ||
                systemHealth.cache.search_hit_rate_pct === undefined
                  ? "—"
                  : `${systemHealth.cache.search_hit_rate_pct}%`}
              </div>
              <div className="text-[11px] text-[var(--mid)]">
                Target &gt;80% · {systemHealth.cache.search_hits ?? 0} hits / {systemHealth.cache.search_misses ?? 0} misses ({systemHealth.cache.size}/{systemHealth.cache.maxEntries})
              </div>
            </div>
          </div>
          <p className="text-[11px] text-[var(--mid)]">
            In-process latency, OTP delivery, and LRU cache counters reflect the current Node.js worker and reset on restart. For multi-worker uptime/p95 alerts and durable OTP delivery history, pair with external uptime monitoring and your MSG91/SMTP provider dashboards.
          </p>
        </div>
      )}

      {/* Quick Links */}
      <div className="grid sm:grid-cols-3 gap-3">
        <Link href="/admin/governance" className="gk-card p-4 hover:border-[var(--brand)] transition-colors">
          <div className="text-sm font-bold text-[var(--dark)]">Subjects &amp; Locations</div>
          <p className="text-xs text-[var(--mid)] mt-1">4-tier hierarchy, city activation toggle, density caps, update requests.</p>
        </Link>
        <Link href="/admin/trust-safety" className="gk-card p-4 hover:border-[var(--brand)] transition-colors">
          <div className="text-sm font-bold text-[var(--dark)]">Trust, Safety &amp; Audit</div>
          <p className="text-xs text-[var(--mid)] mt-1">Complaints, student blacklist, agencies, staff, immutable audit log.</p>
        </Link>
        <Link href="/staff" className="gk-card p-4 hover:border-[var(--brand)] transition-colors">
          <div className="text-sm font-bold text-[var(--dark)]">Manual Redaction Queue</div>
          <p className="text-xs text-[var(--mid)] mt-1">Review and mask government ID documents before tutor approval.</p>
        </Link>
      </div>
    </div>
  );
}
