"use client";

import React, { useState } from "react";
import { Lock, Save, Send } from "lucide-react";
import { useRole } from "@/lib/role-context";
import { StatusBadge } from "@/components/StatusBadge";

export default function TutorEditProfilePage() {
  const { showToast } = useRole();
  const [bio, setBio] = useState(
    "M.Sc. Physics (Gold Medalist) with 8 years coaching CBSE Class 11–12 and JEE aspirants across Dharampeth and Ramdaspeth."
  );
  const [areas, setAreas] = useState("Dharampeth, Ramdaspeth, Sitabuldi");
  const [fieldName, setFieldName] = useState("Subjects");
  const [proposedValue, setProposedValue] = useState("");
  const [reason, setReason] = useState("");

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Edit Profile &amp; Locked Field Requests
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Bio, photo, and service areas are freely editable. Subjects, stream, levels, and educational documents are locked post-approval (§8.4).
        </p>
      </div>

      {/* Freely Editable */}
      <div className="gk-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--dark)]">Freely Editable Fields</h2>
          <StatusBadge variant="green">Instant Save</StatusBadge>
        </div>
        <div>
          <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Bio</label>
          <textarea
            className="gk-input min-h-[90px]"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
            Service Areas (Max 5, same city)
          </label>
          <input
            className="gk-input"
            value={areas}
            onChange={(e) => setAreas(e.target.value)}
          />
        </div>
        <button
          type="button"
          onClick={async () => {
            await fetch("/api/v1/tutor/profile", {
              method: "PUT",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ bio }),
            }).catch(() => {});
            showToast("Profile updated & search cache invalidated!");
          }}
          className="gk-btn-primary text-xs"
        >
          <Save className="w-3.5 h-3.5" /> Save Changes
        </button>
      </div>

      {/* Locked Fields + Update Request */}
      <div className="gk-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--dark)] flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-[var(--amber)]" />
            Locked Fields — Submit Update Request
          </h2>
          <StatusBadge variant="amber">Admin Review Required</StatusBadge>
        </div>

        <p className="text-xs text-[var(--mid)]">
          Existing verified data remains active until Main Admin approves the requested change.
        </p>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
              Locked Field
            </label>
            <select
              className="gk-input"
              value={fieldName}
              onChange={(e) => setFieldName(e.target.value)}
            >
              <option>Subjects</option>
              <option>Stream</option>
              <option>Classes / Levels</option>
              <option>Educational Documents</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
              Proposed New Value
            </label>
            <input
              className="gk-input"
              placeholder="e.g. + Chemistry (Class 11–12)"
              value={proposedValue}
              onChange={(e) => setProposedValue(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
            Reason / Proof Summary
          </label>
          <textarea
            className="gk-input min-h-[70px]"
            placeholder="Explain why this locked field should be updated..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <button
          type="button"
          disabled={!proposedValue.trim() || !reason.trim()}
          onClick={async () => {
            await fetch("/api/v1/tutor/update-request", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ field_name: fieldName, new_value: proposedValue, reason }),
            }).catch(() => {});
            showToast(`Update Request submitted for ${fieldName}`);
            setProposedValue("");
            setReason("");
          }}
          className="gk-btn-primary text-xs"
        >
          <Send className="w-3.5 h-3.5" /> Submit Update Request
        </button>
      </div>
    </div>
  );
}
