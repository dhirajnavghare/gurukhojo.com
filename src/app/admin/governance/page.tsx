"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { fetchSearchData } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";
import type { SubjectHierarchyFull } from "@/lib/types";

type Tab = "SUBJECTS" | "LOCATIONS" | "DENSITY" | "UPDATES" | "SUBJECT_REQS";

interface CityRow {
  id: string;
  name: string;
  state: string | null;
  is_active: number | boolean;
  area_count?: number;
  active_tutors?: number;
}

interface CapRow {
  id: string;
  subject_id: string;
  level_id: string;
  subject_name: string;
  level_name: string;
  pincode: string;
  max_tutors: number;
}

interface ProfileUpdateRow {
  id: string;
  tutor_name: string;
  field_name: string;
  old_value: unknown;
  new_value: unknown;
  reason: string | null;
}

interface SubjectRequestRow {
  id: string;
  tutor_name: string;
  requested_name: string;
  level_name: string | null;
  reason: string | null;
}

function formatVal(val: unknown): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "string") return val;
  return JSON.stringify(val);
}

export default function AdminGovernancePage() {
  const { showToast } = useRole();
  const [tab, setTab] = useState<Tab>("SUBJECTS");
  const [categories, setCategories] = useState<SubjectHierarchyFull[]>([]);
  const [cities, setCities] = useState<CityRow[]>([]);
  const [caps, setCaps] = useState<CapRow[]>([]);
  const [updates, setUpdates] = useState<ProfileUpdateRow[]>([]);
  const [subjReqs, setSubjReqs] = useState<SubjectRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [{ data }, govRes, updRes] = await Promise.all([
        fetchSearchData(),
        fetch("/api/v1/admin/governance", { credentials: "same-origin" }),
        fetch("/api/v1/admin/update-requests", { credentials: "same-origin" }),
      ]);
      setCategories(data.categories);

      if (govRes.ok) {
        const g = await govRes.json();
        setCities(Array.isArray(g.cities) ? g.cities : []);
        setCaps(Array.isArray(g.caps) ? g.caps : []);
      } else {
        const body = await govRes.json().catch(() => null);
        setError(body?.message || "Unable to load governance records.");
      }

      if (updRes.ok) {
        const u = await updRes.json();
        setUpdates(Array.isArray(u.profile_change_requests) ? u.profile_change_requests : []);
        setSubjReqs(Array.isArray(u.subject_addition_requests) ? u.subject_addition_requests : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load governance data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const toggleCity = async (c: CityRow) => {
    const nextActive = !Boolean(c.is_active);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/governance", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resource: "toggle_city", id: c.id, is_active: nextActive }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.message || "Failed to toggle city status.");
        return;
      }
      setCities((prev) =>
        prev.map((item) => (item.id === c.id ? { ...item, is_active: nextActive } : item))
      );
      showToast(`${c.name} ${nextActive ? "activated" : "disabled"}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    }
  };

  const raiseCap = async (cap: CapRow) => {
    const nextMax = Number(cap.max_tutors) + 2;
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/governance", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resource: "density_cap",
          subject_id: cap.subject_id,
          level_id: cap.level_id,
          pincode: cap.pincode,
          max_tutors: nextMax,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.message || "Failed to update density cap.");
        return;
      }
      setCaps((prev) =>
        prev.map((x) => (x.id === cap.id ? { ...x, max_tutors: nextMax } : x))
      );
      showToast(`Raised density cap for ${cap.subject_name} (${cap.pincode}) to ${nextMax}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    }
  };

  const decideUpdate = async (
    id: string,
    kind: "profile" | "subject",
    decision: "APPROVE" | "REJECT",
    label: string
  ) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/update-requests/${encodeURIComponent(id)}/approve`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, decision }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to process request.");
        return;
      }
      if (kind === "profile") {
        setUpdates((p) => p.filter((x) => x.id !== id));
      } else {
        setSubjReqs((p) => p.filter((x) => x.id !== id));
      }
      showToast(`${decision === "APPROVE" ? "Approved" : "Rejected"} ${label}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    }
  };

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: "SUBJECTS", label: "4-Tier Subjects" },
    { key: "LOCATIONS", label: `Cities (${cities.length})` },
    { key: "DENSITY", label: `Density Caps (${caps.length})` },
    { key: "UPDATES", label: `Update Requests (${updates.length})` },
    { key: "SUBJECT_REQS", label: `Subject Requests (${subjReqs.length})` },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Governance: Subjects, Locations &amp; Caps
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Centralized Main Admin controls. Changes invalidate the in-memory search cache immediately.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
              tab === t.key
                ? "bg-[var(--brand)] text-white border-[var(--brand)]"
                : "bg-white text-[var(--dark3)] border-[var(--border)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="gk-card p-8 text-center text-xs text-[var(--mid)]">
          Loading governance data…
        </div>
      ) : (
        <>
          {tab === "SUBJECTS" && (
            <div className="space-y-3">
              {categories.length === 0 ? (
                <div className="gk-card p-6 text-center text-xs text-[var(--mid)]">
                  No subject categories found.
                </div>
              ) : (
                categories.map((cat) => (
                  <div key={cat.id} className="gk-card p-5 space-y-3">
                    <div className="text-sm font-bold text-[var(--brand)]">{cat.name}</div>
                    <div className="grid md:grid-cols-2 gap-3">
                      {cat.boards.map((board) => (
                        <div key={board.id} className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2">
                          <div className="text-xs font-bold text-[var(--dark)]">{board.name}</div>
                          {board.levels.map((lvl) => (
                            <div key={lvl.id} className="text-xs">
                              <span className="font-semibold text-[var(--dark3)]">{lvl.name}: </span>
                              <span className="text-[var(--mid)]">
                                {lvl.subjects.map((s) => s.name).join(", ")}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "LOCATIONS" && (
            <div className="gk-card overflow-x-auto">
              {cities.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--mid)]">No cities configured.</div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2.5 px-4">City</th>
                      <th className="py-2.5 px-4">State</th>
                      <th className="py-2.5 px-4">Areas</th>
                      <th className="py-2.5 px-4">Active Tutors</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Launch Toggle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {cities.map((c) => {
                      const active = Boolean(c.is_active);
                      return (
                        <tr key={c.id}>
                          <td className="py-3 px-4 font-semibold">{c.name}</td>
                          <td className="py-3 px-4">{c.state || "—"}</td>
                          <td className="py-3 px-4">{c.area_count ?? "—"}</td>
                          <td className="py-3 px-4">{c.active_tutors ?? "—"}</td>
                          <td className="py-3 px-4">
                            <StatusBadge variant={active ? "green" : "gray"}>
                              {active ? "Enabled" : "Disabled"}
                            </StatusBadge>
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() => toggleCity(c)}
                              className="gk-btn-outline text-[11px] py-1 px-2.5"
                            >
                              {active ? "Disable" : "Activate"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === "DENSITY" && (
            <div className="gk-card overflow-x-auto">
              {caps.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--mid)]">
                  No density caps configured.
                </div>
              ) : (
                <table className="w-full text-xs text-left">
                  <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                    <tr>
                      <th className="py-2.5 px-4">Subject / Level</th>
                      <th className="py-2.5 px-4">Pincode</th>
                      <th className="py-2.5 px-4">Max Tutors</th>
                      <th className="py-2.5 px-4">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {caps.map((cap) => (
                      <tr key={cap.id}>
                        <td className="py-3 px-4 font-semibold">
                          {cap.subject_name} · {cap.level_name}
                        </td>
                        <td className="py-3 px-4 font-mono">{cap.pincode}</td>
                        <td className="py-3 px-4 font-bold">{cap.max_tutors}</td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => raiseCap(cap)}
                            className="gk-btn-outline text-[11px] py-1 px-2.5"
                          >
                            Raise Cap +2
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {tab === "UPDATES" && (
            <div className="space-y-3">
              {updates.length === 0 ? (
                <div className="gk-card p-6 text-center text-xs text-[var(--green)] font-semibold">
                  No pending locked-field update requests.
                </div>
              ) : (
                updates.map((u) => (
                  <div key={u.id} className="gk-card p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs space-y-1">
                      <div className="font-bold text-[var(--dark)]">
                        {u.tutor_name} — {u.field_name}
                      </div>
                      <div className="text-[var(--mid)]">
                        {formatVal(u.old_value)} →{" "}
                        <strong className="text-[var(--brand)]">{formatVal(u.new_value)}</strong>
                      </div>
                      {u.reason && <div className="text-[var(--dark3)]">{u.reason}</div>}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => decideUpdate(u.id, "profile", "APPROVE", u.tutor_name)}
                        className="gk-btn-primary text-xs py-1.5"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => decideUpdate(u.id, "profile", "REJECT", u.tutor_name)}
                        className="gk-btn-outline text-xs py-1.5"
                      >
                        <X className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "SUBJECT_REQS" && (
            <div className="space-y-3">
              {subjReqs.length === 0 ? (
                <div className="gk-card p-6 text-center text-xs text-[var(--green)] font-semibold">
                  No pending subject addition requests.
                </div>
              ) : (
                subjReqs.map((sr) => (
                  <div key={sr.id} className="gk-card p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs space-y-1">
                      <div className="font-bold text-[var(--dark)]">
                        {sr.requested_name} ({sr.level_name || "Unassigned Level"})
                      </div>
                      <div className="text-[var(--mid)]">
                        Requested by {sr.tutor_name}
                        {sr.reason ? ` · ${sr.reason}` : ""}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => decideUpdate(sr.id, "subject", "APPROVE", sr.requested_name)}
                        className="gk-btn-primary text-xs py-1.5"
                      >
                        Approve Subject
                      </button>
                      <button
                        type="button"
                        onClick={() => decideUpdate(sr.id, "subject", "REJECT", sr.requested_name)}
                        className="gk-btn-outline text-xs py-1.5"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
