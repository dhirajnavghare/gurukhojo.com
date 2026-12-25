"use client";

import React, { useState } from "react";
import { Check, X } from "lucide-react";
import {
  MOCK_CITIES,
  MOCK_DENSITY_CAPS,
  MOCK_SUBJECT_ADDITION_REQUESTS,
  MOCK_SUBJECT_HIERARCHY,
  MOCK_UPDATE_REQUESTS,
} from "@/lib/mock-data";
import { StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

type Tab = "SUBJECTS" | "LOCATIONS" | "DENSITY" | "UPDATES" | "SUBJECT_REQS";

export default function AdminGovernancePage() {
  const { showToast } = useRole();
  const [tab, setTab] = useState<Tab>("SUBJECTS");
  const [cities, setCities] = useState(MOCK_CITIES);
  const [caps, setCaps] = useState(MOCK_DENSITY_CAPS);
  const [updates, setUpdates] = useState(MOCK_UPDATE_REQUESTS);
  const [subjReqs, setSubjReqs] = useState(MOCK_SUBJECT_ADDITION_REQUESTS);

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: "SUBJECTS", label: "4-Tier Subjects" },
    { key: "LOCATIONS", label: "Cities & Areas" },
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
          Centralized Main Admin controls. Changes synchronously invalidate Redis search cache keys.
        </p>
      </div>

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

      {tab === "SUBJECTS" && (
        <div className="space-y-3">
          {MOCK_SUBJECT_HIERARCHY.map((cat) => (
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
          ))}
        </div>
      )}

      {tab === "LOCATIONS" && (
        <div className="gk-card overflow-x-auto">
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
              {cities.map((c) => (
                <tr key={c.id}>
                  <td className="py-3 px-4 font-semibold">{c.name}</td>
                  <td className="py-3 px-4">{c.state}</td>
                  <td className="py-3 px-4">{c.area_count}</td>
                  <td className="py-3 px-4">{c.active_tutors}</td>
                  <td className="py-3 px-4">
                    <StatusBadge variant={c.is_active ? "green" : "gray"}>
                      {c.is_active ? "Enabled" : "Disabled"}
                    </StatusBadge>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => {
                        const nextActive = !c.is_active;
                        setCities((prev) =>
                          prev.map((item) =>
                            item.id === c.id ? { ...item, is_active: nextActive } : item
                          )
                        );
                        fetch("/api/v1/admin/governance", {
                          method: "POST",
                          credentials: "same-origin",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ resource: "toggle_city", id: c.id, is_active: nextActive }),
                        }).catch(() => {});
                        showToast(`Toggled city activation for ${c.name}`);
                      }}
                      className="gk-btn-outline text-[11px] py-1 px-2.5"
                    >
                      {c.is_active ? "Disable" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "DENSITY" && (
        <div className="gk-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[var(--surface)] text-[var(--mid)] border-b border-[var(--border)]">
              <tr>
                <th className="py-2.5 px-4">Subject / Level</th>
                <th className="py-2.5 px-4">Area (Pincode)</th>
                <th className="py-2.5 px-4">Active / Max</th>
                <th className="py-2.5 px-4">Waitlisted</th>
                <th className="py-2.5 px-4">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {caps.map((cap) => (
                <tr key={cap.id}>
                  <td className="py-3 px-4 font-semibold">
                    {cap.subject_name} · {cap.level_name}
                  </td>
                  <td className="py-3 px-4">
                    {cap.area_name} ({cap.pincode})
                  </td>
                  <td className="py-3 px-4 font-bold">
                    {cap.active_tutors} / {cap.max_tutors}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge variant={cap.waitlisted_tutors > 0 ? "amber" : "gray"}>
                      {cap.waitlisted_tutors} waitlisted
                    </StatusBadge>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => {
                        setCaps((prev) =>
                          prev.map((x) =>
                            x.id === cap.id ? { ...x, max_tutors: x.max_tutors + 2 } : x
                          )
                        );
                        showToast(`Raised density cap for ${cap.subject_name} in ${cap.area_name} (+2)`);
                      }}
                      className="gk-btn-outline text-[11px] py-1 px-2.5"
                    >
                      Raise Cap +2
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
                    {u.old_value} → <strong className="text-[var(--brand)]">{u.new_value}</strong>
                  </div>
                  <div className="text-[var(--dark3)]">{u.reason}</div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUpdates((p) => p.filter((x) => x.id !== u.id));
                      showToast(`Approved update request for ${u.tutor_name}`);
                    }}
                    className="gk-btn-primary text-xs py-1.5"
                  >
                    <Check className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUpdates((p) => p.filter((x) => x.id !== u.id));
                      showToast(`Rejected update request for ${u.tutor_name}`);
                    }}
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
                    {sr.requested_name} ({sr.level_name})
                  </div>
                  <div className="text-[var(--mid)]">
                    Requested by {sr.tutor_name} · {sr.city_name} · {sr.reason}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubjReqs((p) => p.filter((x) => x.id !== sr.id));
                      showToast(`Approved subject: ${sr.requested_name}`);
                    }}
                    className="gk-btn-primary text-xs py-1.5"
                  >
                    Approve Subject
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSubjReqs((p) => p.filter((x) => x.id !== sr.id));
                      showToast(`Rejected subject: ${sr.requested_name}`);
                    }}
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
    </div>
  );
}
