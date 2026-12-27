"use client";

import React, { useEffect, useState } from "react";
import { FileUp, Lock, Save, Search, Send } from "lucide-react";
import { fetchSearchData } from "@/lib/api";
import { useRole } from "@/lib/role-context";
import { StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { PasswordSecurityCard } from "@/components/PasswordSecurityCard";
import type { AreaPublic } from "@/lib/types";

export default function TutorEditProfilePage() {
  const { showToast } = useRole();
  const [bio, setBio] = useState("");
  const [photoKey, setPhotoKey] = useState("");
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [areaFilter, setAreaFilter] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldName, setFieldName] = useState("stream");
  const [proposedValue, setProposedValue] = useState("");
  const [reason, setReason] = useState("");
  const [submittingReq, setSubmittingReq] = useState(false);

  useEffect(() => {
    Promise.all([
      fetchSearchData().catch(() => ({ data: { areas: [] as AreaPublic[], categories: [] } })),
      fetch("/api/v1/tutor/profile", { credentials: "same-origin" }),
    ])
      .then(async ([searchRes, r]) => {
        setAreas(searchRes.data.areas);
        if (!r.ok) {
          const body = (await r.json().catch(() => ({}))) as { message?: string };
          setError(body.message || "Could not load tutor profile.");
          return;
        }
        const data = (await r.json()) as {
          bio?: string | null;
          photo_s3_key?: string | null;
          service_area_ids?: string[];
        };
        if (typeof data.bio === "string") setBio(data.bio);
        if (typeof data.photo_s3_key === "string") setPhotoKey(data.photo_s3_key);
        if (Array.isArray(data.service_area_ids)) {
          setSelectedAreas(data.service_area_ids.map(String));
        }
      })
      .catch(() => setError("Network error loading tutor profile."))
      .finally(() => setLoading(false));
  }, []);

  const toggleArea = (id: string) => {
    const area = areas.find((a) => a.id === id);
    if (!area) return;
    if (selectedAreas.includes(id)) {
      setSelectedAreas((prev) => prev.filter((x) => x !== id));
      return;
    }
    if (selectedAreas.length >= 5) {
      showToast("SERVICE_AREA_LIMIT_REACHED: Max 5 service areas allowed.");
      return;
    }
    const existingCity = areas.find((a) => a.id === selectedAreas[0])?.city_id;
    if (existingCity && existingCity !== area.city_id) {
      showToast("Single-city constraint: all service areas must be within the same city.");
      return;
    }
    setSelectedAreas((prev) => [...prev, id]);
  };

  const handlePhotoUpload = async (file: File) => {
    setError(null);
    setUploadingPhoto(true);
    try {
      const form = new FormData();
      form.append("doc_type", "OTHER");
      form.append("file", file);
      const res = await fetch("/api/v1/tutor/documents", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.s3_key) {
        setError(body?.message || "Profile photo upload failed.");
        return;
      }
      setPhotoKey(String(body.s3_key));
      const saveRes = await fetch("/api/v1/tutor/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ photo_s3_key: body.s3_key }),
      });
      if (!saveRes.ok) {
        const errBody = await saveRes.json().catch(() => null);
        setError(errBody?.message || "Could not save uploaded photo.");
        return;
      }
      showToast("Profile photo updated.");
    } catch {
      setError("Network error uploading photo.");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveBio = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/v1/tutor/profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bio,
          service_area_ids: selectedAreas,
          ...(photoKey ? { photo_s3_key: photoKey } : {}),
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not save profile changes.");
        return;
      }
      showToast("Profile updated successfully.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateRequest = async () => {
    setError(null);
    setSubmittingReq(true);
    try {
      const res = await fetch("/api/v1/tutor/update-request", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          field_name: fieldName,
          new_value: proposedValue.trim(),
          reason: reason.trim(),
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not submit update request.");
        return;
      }
      showToast(`Update request submitted for ${fieldName}.`);
      setProposedValue("");
      setReason("");
    } catch {
      setError("Network error submitting update request.");
    } finally {
      setSubmittingReq(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Edit Profile & Locked Field Requests"
        description="Bio, photo, and service areas save immediately. Subjects, stream, classes, and qualification documents require admin review after approval."
        breadcrumbs={[
          { label: "Tutor Dashboard", href: "/tutor" },
          { label: "Edit Profile" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-xl bg-[var(--red-light)] border border-[var(--red)]/25 px-4 py-3 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="gk-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--dark)]">Freely Editable Fields</h2>
          <StatusBadge variant="green">Instant Save</StatusBadge>
        </div>
        <div>
          <label htmlFor="tutor-profile-bio" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Bio</label>
          <textarea
            id="tutor-profile-bio"
            className="gk-input min-h-[100px]"
            disabled={loading}
            placeholder={loading ? "Loading profile…" : "Describe your teaching experience, subjects, and approach..."}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
          />
        </div>
        <div>
          <span className="text-xs font-semibold text-[var(--dark3)] block mb-1">
            Profile Photo (JPEG / PNG)
          </span>
          <label htmlFor="tutor-profile-photo" className="gk-btn-outline inline-flex items-center gap-2 text-xs cursor-pointer focus-within:ring-2 focus-within:ring-[var(--brand)] focus-within:ring-offset-1">
            <FileUp className="w-3.5 h-3.5" />
            {uploadingPhoto ? "Uploading…" : photoKey ? "Replace Profile Photo" : "Upload Profile Photo"}
            <input
              id="tutor-profile-photo"
              type="file"
              accept="image/jpeg,image/png"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handlePhotoUpload(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label htmlFor="profile-area-filter" className="text-xs font-semibold text-[var(--dark3)]">
              Service Areas (Max 5 · Single-city constraint · {selectedAreas.length}/5)
            </label>
            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="profile-area-filter"
                className="gk-input gk-input-sm pl-8"
                placeholder="Filter areas…"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
              />
            </div>
          </div>
          {areas.length === 0 ? (
            <div className="text-xs text-[var(--mid)]">No active localities loaded.</div>
          ) : (
            <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto pr-1">
              {areas
                .filter((area) => {
                  const q = areaFilter.trim().toLowerCase();
                  return !q || area.name.toLowerCase().includes(q) || (area.city_name || "").toLowerCase().includes(q);
                })
                .map((area) => {
                  const active = selectedAreas.includes(area.id);
                  return (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => toggleArea(area.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                        active
                          ? "bg-[var(--brand-light)] text-[var(--brand)] border-[var(--brand)]"
                          : "bg-[var(--white)] text-[var(--dark3)] border-[var(--border)] hover:border-[var(--brand)]"
                      }`}
                    >
                      {area.name} ({area.city_name})
                    </button>
                  );
                })}
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={saving || loading}
          onClick={() => void handleSaveBio()}
          className="gk-btn-primary text-xs"
        >
          <Save className="w-3.5 h-3.5" /> {saving ? "Saving…" : "Save Changes"}
        </button>
      </div>

      <div className="gk-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[var(--dark)] flex items-center gap-1.5">
            <Lock className="w-4 h-4 text-[var(--amber)]" />
            Locked Fields — Submit Update Request
          </h2>
          <StatusBadge variant="amber">Admin Review Required</StatusBadge>
        </div>

        <p className="text-xs text-[var(--mid)]">
          Your existing approved details stay active until the requested change is reviewed.
        </p>

        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="update-field" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Locked Field</label>
            <select id="update-field" className="gk-input" value={fieldName} onChange={(e) => setFieldName(e.target.value)}>
              <option value="stream">Stream</option>
              <option value="subjects">Subjects</option>
              <option value="classes">Classes / Levels</option>
              <option value="educational_documents">Educational Documents</option>
            </select>
          </div>
          <div>
            <label htmlFor="update-new-value" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Proposed New Value</label>
            <input
              id="update-new-value"
              className="gk-input"
              placeholder="e.g. Science or Physics (Class 11–12)"
              value={proposedValue}
              onChange={(e) => setProposedValue(e.target.value)}
            />
            {(fieldName === "subjects" || fieldName === "classes") && (
              <p className="text-[11px] text-[var(--mid)] mt-1">
                Include exact subject name, board, and class/level — Main Admin applies the verified catalog mapping upon approval.
              </p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="update-reason" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Reason / Proof Summary</label>
          <textarea
            id="update-reason"
            className="gk-input min-h-[70px]"
            placeholder="Explain why this locked field should be updated..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>

        <button
          type="button"
          disabled={!proposedValue.trim() || !reason.trim() || submittingReq}
          onClick={() => void handleUpdateRequest()}
          className="gk-btn-primary text-xs"
        >
          <Send className="w-3.5 h-3.5" /> {submittingReq ? "Submitting…" : "Submit Update Request"}
        </button>
      </div>

      <PasswordSecurityCard />
    </div>
  );
}
