"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { fetchSearchData } from "@/lib/api";
import { StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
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

interface AreaRow {
  id: string;
  city_id: string;
  city_name: string;
  name: string;
  pincode: string;
  latitude: number | string;
  longitude: number | string;
  is_active: number | boolean;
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
  const [areas, setAreas] = useState<AreaRow[]>([]);
  const [caps, setCaps] = useState<CapRow[]>([]);
  const [updates, setUpdates] = useState<ProfileUpdateRow[]>([]);
  const [subjReqs, setSubjReqs] = useState<SubjectRequestRow[]>([]);
  const [tier, setTier] = useState<"category" | "board" | "level" | "subject">("category");
  const [tierName, setTierName] = useState("");
  const [tierParentId, setTierParentId] = useState("");
  const [tierSortOrder, setTierSortOrder] = useState(0);
  const [newCityName, setNewCityName] = useState("");
  const [newCityState, setNewCityState] = useState("Maharashtra");
  const [newCityActive, setNewCityActive] = useState(false);
  const [areaCityId, setAreaCityId] = useState("");
  const [areaName, setAreaName] = useState("");
  const [areaPincode, setAreaPincode] = useState("");
  const [areaLat, setAreaLat] = useState("");
  const [areaLng, setAreaLng] = useState("");
  const [capSubjectId, setCapSubjectId] = useState("");
  const [capLevelId, setCapLevelId] = useState("");
  const [capPincode, setCapPincode] = useState("");
  const [capMaxTutors, setCapMaxTutors] = useState(10);
  const [subjectLevelOverrides, setSubjectLevelOverrides] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [{ data }, govRes, areaRes, updRes] = await Promise.all([
        fetchSearchData(),
        fetch("/api/v1/admin/governance", { credentials: "same-origin" }),
        fetch("/api/v1/admin/areas", { credentials: "same-origin" }),
        fetch("/api/v1/admin/update-requests", { credentials: "same-origin" }),
      ]);
      setCategories(data.categories);

      if (govRes.ok) {
        const g = await govRes.json();
        const cityList = Array.isArray(g.cities) ? g.cities : [];
        setCities(cityList);
        setAreaCityId((prev) => prev || cityList[0]?.id || "");
        setCaps(Array.isArray(g.caps) ? g.caps : []);
      } else {
        const body = await govRes.json().catch(() => null);
        setError(body?.message || "Unable to load governance records.");
      }

      if (areaRes.ok) {
        const a = await areaRes.json();
        setAreas(Array.isArray(a.areas) ? a.areas : []);
      } else {
        const body = await areaRes.json().catch(() => null);
        setError((prev) => prev || body?.message || "Unable to load serviceable areas.");
      }

      if (updRes.ok) {
        const u = await updRes.json();
        setUpdates(Array.isArray(u.profile_change_requests) ? u.profile_change_requests : []);
        setSubjReqs(Array.isArray(u.subject_addition_requests) ? u.subject_addition_requests : []);
      } else {
        const body = await updRes.json().catch(() => null);
        setError((prev) => prev || body?.message || "Unable to load update requests.");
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

  const removeCap = async (cap: CapRow) => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/governance", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resource: "remove_density_cap", id: cap.id }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.message || "Failed to remove density cap.");
        return;
      }
      setCaps((prev) => prev.filter((x) => x.id !== cap.id));
      showToast(`Removed density cap for ${cap.subject_name} (${cap.pincode}).`);
    } catch {
      setError("Network error removing density cap.");
    }
  };

  const raiseCap = async (cap: CapRow) => {
    const nextMax = Math.min(500, Number(cap.max_tutors) + 2);
    if (nextMax === Number(cap.max_tutors)) {
      setError("Density cap is already at the maximum limit (500 tutors).");
      return;
    }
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
    label: string,
    overrideLevelId?: string
  ) => {
    setError(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/v1/admin/update-requests/${encodeURIComponent(id)}/approve`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          decision,
          ...(kind === "subject" && overrideLevelId ? { level_id: overrideLevelId } : {}),
        }),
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
    } finally {
      setBusyId(null);
    }
  };

  const allBoards = categories.flatMap((c) => c.boards.map((b) => ({ id: b.id, label: `${c.name} → ${b.name}` })));
  const allLevels = categories.flatMap((c) =>
    c.boards.flatMap((b) => b.levels.map((l) => ({ id: l.id, label: `${b.name} → ${l.name}` })))
  );
  const allSubjects = categories.flatMap((c) =>
    c.boards.flatMap((b) =>
      b.levels.flatMap((l) =>
        l.subjects.map((s) => ({ id: s.id, levelId: l.id, label: `${s.name} (${b.name} · ${l.name})` }))
      )
    )
  );

  const createHierarchyItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/subjects", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tier,
          name: tierName.trim(),
          parent_id: tier === "category" ? undefined : tierParentId,
          sort_order: tier === "level" ? Number(tierSortOrder) || 0 : undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to add hierarchy item.");
        return;
      }
      setTierName("");
      showToast(`Added ${tier}: ${body?.name || tierName.trim()}.`);
      await loadAll();
    } catch {
      setError("Network error adding subject item.");
    }
  };

  const createCity = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/governance", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resource: "city",
          name: newCityName.trim(),
          state: newCityState.trim() || undefined,
          is_active: newCityActive,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to create city.");
        return;
      }
      setNewCityName("");
      setNewCityActive(false);
      showToast("City added.");
      await loadAll();
    } catch {
      setError("Network error adding city.");
    }
  };

  const createArea = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const lat = Number(areaLat);
    const lng = Number(areaLng);
    if (!areaCityId || !areaName.trim() || !/^\d{6}$/.test(areaPincode) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setError("Select a city and enter area name, 6-digit pincode, and numeric latitude/longitude.");
      return;
    }
    try {
      const res = await fetch("/api/v1/admin/areas", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          city_id: areaCityId,
          name: areaName.trim(),
          pincode: areaPincode,
          latitude: lat,
          longitude: lng,
          is_active: true,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to create area.");
        return;
      }
      setAreaName("");
      setAreaPincode("");
      setAreaLat("");
      setAreaLng("");
      showToast("Area added (coordinates stay hidden from public APIs).");
      await loadAll();
    } catch {
      setError("Network error adding area.");
    }
  };

  const toggleArea = async (area: AreaRow) => {
    const nextActive = !Boolean(area.is_active);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/areas", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", id: area.id, is_active: nextActive }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(body?.message || "Failed to toggle area.");
        return;
      }
      setAreas((prev) => prev.map((a) => (a.id === area.id ? { ...a, is_active: nextActive } : a)));
      showToast(`${area.name} ${nextActive ? "enabled" : "disabled"}.`);
    } catch {
      setError("Network error toggling area.");
    }
  };

  const saveDensityCap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/governance", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resource: "density_cap",
          subject_id: capSubjectId,
          level_id: capLevelId,
          pincode: capPincode,
          max_tutors: Number(capMaxTutors),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to save density cap.");
        return;
      }
      setCapPincode("");
      showToast("Density cap saved.");
      await loadAll();
    } catch {
      setError("Network error saving density cap.");
    }
  };

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: "SUBJECTS", label: "4-Tier Subjects" },
    { key: "LOCATIONS", label: `Cities & Areas (${cities.length}/${areas.length})` },
    { key: "DENSITY", label: `Density Caps (${caps.length})` },
    { key: "UPDATES", label: `Update Requests (${updates.length})` },
    { key: "SUBJECT_REQS", label: `Subject Requests (${subjReqs.length})` },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Subjects, Locations & Caps"
        description="Manage the 4-tier subject hierarchy, city launch toggles, serviceable areas, and density caps. Updates clear search cache immediately."
        breadcrumbs={[
          { label: "Admin Dashboard", href: "/admin" },
          { label: "Subjects & Locations" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-sm text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="gk-tab-bar">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`gk-tab ${tab === t.key ? "gk-tab-active" : ""}`}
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
            <div className="space-y-4">
              <form onSubmit={createHierarchyItem} className="gk-card p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <label htmlFor="gov-tier" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Tier</label>
                  <select
                    id="gov-tier"
                    className="gk-input text-xs"
                    value={tier}
                    onChange={(e) => {
                      const next = e.target.value as "category" | "board" | "level" | "subject";
                      setTier(next);
                      setTierParentId("");
                    }}
                  >
                    <option value="category">1. Category</option>
                    <option value="board">2. Board</option>
                    <option value="level">3. Level</option>
                    <option value="subject">4. Subject</option>
                  </select>
                </div>
                {tier !== "category" && (
                  <div className="lg:col-span-2">
                    <label htmlFor="gov-tier-parent" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
                      Parent {tier === "board" ? "Category" : tier === "level" ? "Board" : "Level"}
                    </label>
                    <select id="gov-tier-parent" className="gk-input text-xs" required value={tierParentId} onChange={(e) => setTierParentId(e.target.value)}>
                      <option value="">Select parent</option>
                      {tier === "board" && categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      {tier === "level" && allBoards.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
                      {tier === "subject" && allLevels.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                    </select>
                  </div>
                )}
                <div>
                  <label htmlFor="gov-tier-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Name *</label>
                  <input id="gov-tier-name" className="gk-input text-xs" required value={tierName} onChange={(e) => setTierName(e.target.value)} placeholder={`New ${tier} name`} />
                </div>
                {tier === "level" && (
                  <div>
                    <label htmlFor="gov-tier-sort" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Sort Order</label>
                    <input id="gov-tier-sort" type="number" className="gk-input text-xs" value={tierSortOrder} onChange={(e) => setTierSortOrder(Number(e.target.value))} />
                  </div>
                )}
                <button type="submit" className="gk-btn-primary text-xs py-2">
                  <Plus className="w-3.5 h-3.5" /> Add {tier}
                </button>
              </form>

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
            <div className="space-y-4">
              <form onSubmit={createCity} className="gk-card p-4 grid sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="gov-city-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">City Name *</label>
                  <input id="gov-city-name" className="gk-input text-xs" required value={newCityName} onChange={(e) => setNewCityName(e.target.value)} placeholder="Wardha" />
                </div>
                <div>
                  <label htmlFor="gov-city-state" className="text-xs font-semibold text-[var(--dark3)] block mb-1">State</label>
                  <input id="gov-city-state" className="gk-input text-xs" value={newCityState} onChange={(e) => setNewCityState(e.target.value)} placeholder="Maharashtra" />
                </div>
                <label className="inline-flex items-center gap-1.5 text-xs text-[var(--dark3)] h-10">
                  <input type="checkbox" checked={newCityActive} onChange={(e) => setNewCityActive(e.target.checked)} />
                  Launch active immediately
                </label>
                <button type="submit" className="gk-btn-primary text-xs py-2">
                  <Plus className="w-3.5 h-3.5" /> Add City
                </button>
              </form>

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
                                onClick={() => {
                                  if (!active || window.confirm(`Disable city "${c.name}" and hide its areas from search?`)) {
                                    void toggleCity(c);
                                  }
                                }}
                                className="gk-btn-outline gk-btn-sm"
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

              <form onSubmit={createArea} className="gk-card p-4 grid sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <div>
                  <label htmlFor="gov-area-city" className="text-xs font-semibold text-[var(--dark3)] block mb-1">City *</label>
                  <select id="gov-area-city" className="gk-input text-xs" required value={areaCityId} onChange={(e) => setAreaCityId(e.target.value)}>
                    <option value="">Select city</option>
                    {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="gov-area-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Area Name *</label>
                  <input id="gov-area-name" className="gk-input text-xs" required value={areaName} onChange={(e) => setAreaName(e.target.value)} placeholder="Pratap Nagar" />
                </div>
                <div>
                  <label htmlFor="gov-area-pincode" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Pincode *</label>
                  <input id="gov-area-pincode" className="gk-input text-xs font-mono" maxLength={6} required value={areaPincode} onChange={(e) => setAreaPincode(e.target.value.replace(/\D/g, ""))} placeholder="440022" />
                </div>
                <div>
                  <label htmlFor="gov-area-lat" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Latitude *</label>
                  <input id="gov-area-lat" className="gk-input text-xs font-mono" type="number" min={-90} max={90} step="any" required value={areaLat} onChange={(e) => setAreaLat(e.target.value)} placeholder="21.1145" />
                </div>
                <div>
                  <label htmlFor="gov-area-lng" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Longitude *</label>
                  <input id="gov-area-lng" className="gk-input text-xs font-mono" type="number" min={-180} max={180} step="any" required value={areaLng} onChange={(e) => setAreaLng(e.target.value)} placeholder="79.0372" />
                </div>
                <button type="submit" className="gk-btn-primary text-xs py-2">
                  <Plus className="w-3.5 h-3.5" /> Add Area
                </button>
              </form>

              <div className="gk-card overflow-x-auto">
                <div className="px-4 py-2 bg-[var(--surface)] border-b border-[var(--border)] text-[11px] text-[var(--mid)]">
                  Admin-only coordinates — students and tutors only ever see area names.
                </div>
                {areas.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--mid)]">No areas configured.</div>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
                      <tr>
                        <th className="py-2.5 px-4">Area</th>
                        <th className="py-2.5 px-4">City</th>
                        <th className="py-2.5 px-4">Pincode</th>
                        <th className="py-2.5 px-4">Lat / Lng (Admin Only)</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {areas.map((a) => {
                        const active = Boolean(a.is_active);
                        return (
                          <tr key={a.id}>
                            <td className="py-3 px-4 font-semibold">{a.name}</td>
                            <td className="py-3 px-4">{a.city_name}</td>
                            <td className="py-3 px-4 font-mono">{a.pincode}</td>
                            <td className="py-3 px-4 font-mono text-[11px] text-[var(--mid)]">
                              {a.latitude}, {a.longitude}
                            </td>
                            <td className="py-3 px-4">
                              <StatusBadge variant={active ? "green" : "gray"}>
                                {active ? "Active" : "Disabled"}
                              </StatusBadge>
                            </td>
                            <td className="py-3 px-4">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!active || window.confirm(`Disable area "${a.name}"?`)) {
                                    void toggleArea(a);
                                  }
                                }}
                                className="gk-btn-outline gk-btn-sm"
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
            </div>
          )}

          {tab === "DENSITY" && (
            <div className="space-y-4">
              <form onSubmit={saveDensityCap} className="gk-card p-4 grid sm:grid-cols-4 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label htmlFor="gov-cap-subject" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Subject / Level *</label>
                  <select
                    id="gov-cap-subject"
                    className="gk-input text-xs"
                    required
                    value={capSubjectId}
                    onChange={(e) => {
                      const hit = allSubjects.find((s) => s.id === e.target.value);
                      setCapSubjectId(e.target.value);
                      setCapLevelId(hit?.levelId || "");
                    }}
                  >
                    <option value="">Select subject</option>
                    {allSubjects.map((s) => <option key={`${s.id}|${s.levelId}`} value={s.id}>{s.label}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="gov-cap-pincode" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Pincode *</label>
                  <input id="gov-cap-pincode" className="gk-input text-xs font-mono" maxLength={6} required value={capPincode} onChange={(e) => setCapPincode(e.target.value.replace(/\D/g, ""))} placeholder="440010" />
                </div>
                <div className="flex gap-2 items-end">
                  <div className="flex-1">
                    <label htmlFor="gov-cap-max" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Max Tutors</label>
                    <input id="gov-cap-max" type="number" min={1} max={500} className="gk-input text-xs" value={capMaxTutors} onChange={(e) => setCapMaxTutors(Number(e.target.value))} />
                  </div>
                  <button type="submit" className="gk-btn-primary text-xs py-2">
                    Save Cap
                  </button>
                </div>
              </form>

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
                          <td className="py-3 px-4 flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => raiseCap(cap)}
                              className="gk-btn-outline gk-btn-sm"
                            >
                              Raise Cap +2
                            </button>
                            <button
                              type="button"
                              onClick={() => removeCap(cap)}
                              className="gk-btn-outline gk-btn-sm border-[var(--red)]/30 text-[var(--red)]"
                            >
                              Remove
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
                        disabled={busyId === u.id}
                        onClick={() => decideUpdate(u.id, "profile", "APPROVE", u.tutor_name)}
                        className="gk-btn-primary gk-btn-sm"
                      >
                        <Check className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => decideUpdate(u.id, "profile", "REJECT", u.tutor_name)}
                        className="gk-btn-outline gk-btn-sm"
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
                subjReqs.map((sr) => {
                  const chosenLevel = subjectLevelOverrides[sr.id] || "";
                  const missingLevel = !sr.level_name && !chosenLevel;
                  return (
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
                    <div className="flex flex-wrap items-center gap-2">
                      {!sr.level_name && (
                        <select
                          aria-label={`Select level for ${sr.requested_name}`}
                          className="gk-input gk-input-sm w-44"
                          value={chosenLevel}
                          onChange={(e) =>
                            setSubjectLevelOverrides((prev) => ({ ...prev, [sr.id]: e.target.value }))
                          }
                        >
                          <option value="">Assign level…</option>
                          {allLevels.map((l) => (
                            <option key={l.id} value={l.id}>{l.label}</option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={busyId === sr.id || missingLevel}
                        onClick={() => decideUpdate(sr.id, "subject", "APPROVE", sr.requested_name, chosenLevel || undefined)}
                        className="gk-btn-primary gk-btn-sm"
                      >
                        Approve Subject
                      </button>
                      <button
                        type="button"
                        disabled={busyId === sr.id}
                        onClick={() => decideUpdate(sr.id, "subject", "REJECT", sr.requested_name)}
                        className="gk-btn-outline gk-btn-sm"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                  );
                })
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
