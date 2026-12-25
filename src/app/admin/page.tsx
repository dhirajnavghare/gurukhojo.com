"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock } from "lucide-react";
import {
  MOCK_LEADS,
  MOCK_REDACTION_QUEUE,
  MOCK_VERIFICATION_QUEUE,
} from "@/lib/mock-data";
import { KpiCard } from "@/components/KpiCard";
import { leadStatusVariant, StatusBadge } from "@/components/StatusBadge";

const DEFAULT_PIPELINE = [
  { label: "Unassigned", key: "UNASSIGNED", count: 8, pct: 32, color: "#B45309" },
  { label: "Assigned", key: "ASSIGNED", count: 14, pct: 56, color: "#B84400" },
  { label: "Accepted", key: "ACCEPTED", count: 21, pct: 84, color: "#1D4ED8" },
  { label: "Demo", key: "DEMO_SCHEDULED", count: 11, pct: 44, color: "#6D28D9" },
  { label: "Converted", key: "CONVERTED", count: 19, pct: 76, color: "#0F6E56" },
];

export default function AdminDashboardPage() {
  const [activeTutors, setActiveTutors] = useState(232);
  const [pendingVer, setPendingVer] = useState(MOCK_VERIFICATION_QUEUE.length);
  const [redactionCnt, setRedactionCnt] = useState(MOCK_REDACTION_QUEUE.length);
  const [pipeline, setPipeline] = useState(DEFAULT_PIPELINE);
  const [live, setLive] = useState(false);

  useEffect(() => {
    fetch("/api/v1/admin/kpi", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data || data.source !== "mysql") return;
        setLive(true);
        setActiveTutors(Number(data.active_tutors ?? 0));
        setPendingVer(Number(data.pending_verification ?? 0));
        setRedactionCnt(Number(data.manual_redaction_pending ?? 0));
        const map = data.pipeline || {};
        const maxVal = Math.max(1, ...DEFAULT_PIPELINE.map((b) => Number(map[b.key] ?? 0)));
        setPipeline(
          DEFAULT_PIPELINE.map((b) => {
            const count = Number(map[b.key] ?? 0);
            return { ...b, count, pct: Math.round((count / maxVal) * 100) };
          })
        );
      })
      .catch(() => {});
  }, []);

  const escalated = MOCK_LEADS.filter((l) => l.escalated);
  const stale = MOCK_LEADS.filter((l) => l.stale_72h);
  const totalOpen = pipeline.reduce((sum, p) => sum + p.count, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-[var(--dark)]">
              Admin KPI Dashboard
            </h1>
            <StatusBadge variant={live ? "green" : "amber"}>
              {live ? "Live MySQL" : "Preview Data"}
            </StatusBadge>
          </div>
          <p className="text-sm text-[var(--mid)]">
            Real-time operational governance · Timezone: Asia/Kolkata (IST)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/verification" className="gk-btn-outline text-xs">
            Verification Queue ({pendingVer})
          </Link>
          <Link href="/admin/leads" className="gk-btn-primary text-xs">
            Lead Pipeline <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Active Verified Tutors" value={activeTutors} sub={live ? "From MySQL" : "Preview count"} tone="green" />
        <KpiCard label="Verification Queue" value={pendingVer} sub={`${redactionCnt} awaiting manual redaction`} tone="brand" />
        <KpiCard label="Pipeline Leads" value={totalOpen} sub="Across 5 active stages" tone="amber" />
        <KpiCard label="Converted Leads" value={pipeline.find((p) => p.key === "CONVERTED")?.count ?? 0} sub="Tracked lifecycle total" tone="green" />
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
          {escalated.map((l) => (
            <div key={l.id} className="rounded-lg bg-[var(--red-light)]/50 border border-[var(--red)]/15 p-3 text-xs flex justify-between gap-2">
              <div>
                <div className="font-bold text-[var(--dark)]">
                  {l.id}: {l.subject_name} ({l.level_name})
                </div>
                <div className="text-[var(--mid)]">{l.area_name}, {l.city_name} · [ESCALATED] in admin_notes</div>
              </div>
              <StatusBadge variant="red">{l.status}</StatusBadge>
            </div>
          ))}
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
          {stale.map((l) => (
            <div key={l.id} className="rounded-lg bg-[var(--amber-light)]/50 border border-[var(--amber)]/20 p-3 text-xs flex justify-between gap-2">
              <div>
                <div className="font-bold text-[var(--dark)]">
                  {l.id}: {l.subject_name} → {l.assigned_tutor_name}
                </div>
                <div className="text-[var(--mid)]">{l.area_name} · SMS reminder queued</div>
              </div>
              <StatusBadge variant={leadStatusVariant(l.status)}>{l.status}</StatusBadge>
            </div>
          ))}
        </div>
      </div>

      {/* Pipeline Distribution Bar Chart */}
      <div className="gk-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--dark)]">
            Lead Lifecycle Distribution ({totalOpen} Leads)
          </h2>
          <span className="text-xs text-[var(--mid)] inline-flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--green)]" /> Round-Robin fairness healthy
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
          <p className="text-xs text-[var(--mid)] mt-1">Canvas redaction tool for documents below 90% OCR confidence.</p>
        </Link>
      </div>
    </div>
  );
}
