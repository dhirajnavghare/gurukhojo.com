"use client";

import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { fetchSearchData } from "@/lib/api";
import { GSTIN_REGEX } from "@/lib/types";
import { PageHeader } from "@/components/PageHeader";
import { useRole } from "@/lib/role-context";
import type { AreaPublic } from "@/lib/types";

export default function AgencyOnboardingPage() {
  const { showToast } = useRole();
  const [agencyName, setAgencyName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [areas, setAreas] = useState<AreaPublic[]>([]);
  const [cityId, setCityId] = useState("");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    if (token) {
      setSetupToken(token);
      // Scrub one-time onboarding token from address bar/history & same-origin Referer
      params.delete("token");
      const qs = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
    }

    fetchSearchData()
      .then(({ data }) => {
        setAreas(data.areas);
        if (data.areas.length > 0) {
          setCityId((curr) => curr || data.areas[0].city_id);
        }
      })
      .catch(() => {});
  }, []);

  const cities = useMemo(() => {
    const seen = new Map<string, string>();
    for (const a of areas) {
      if (!seen.has(a.city_id)) seen.set(a.city_id, a.city_name || a.city_id);
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [areas]);

  const cleanGstin = gstin.trim().toUpperCase();
  const validGstin = !cleanGstin || GSTIN_REGEX.test(cleanGstin);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!agencyName.trim() || !contactPerson.trim()) {
      setError("Agency name and contact person are required.");
      return;
    }
    if (!validGstin) {
      setError("Enter a valid 15-character GSTIN or leave it blank.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/agency/setup/complete", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agency_name: agencyName.trim(),
          contact_person: contactPerson.trim(),
          address: address.trim() || undefined,
          city_id: cityId || undefined,
          gst_number: cleanGstin || undefined,
          setup_token: setupToken || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Failed to complete agency setup.");
        return;
      }
      setSetupToken("");
      setDone(true);
      showToast("Agency setup completed — status transitioned to ACTIVE.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader
        title="Agency Onboarding Setup"
        description="Complete setup within your 48-hour onboarding link window. Enforces GSTIN format and single-city scope."
        breadcrumbs={[
          { label: "Agency Console", href: "/agency" },
          { label: "Setup" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      {done ? (
        <div className="gk-card p-8 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 mx-auto text-[var(--green)]" />
          <h2 className="text-lg font-bold text-[var(--dark)]">Agency Activated</h2>
          <p className="text-xs text-[var(--mid)]">
            {agencyName} is now active with single-city scope and verified GSTIN format.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="gk-card p-6 space-y-4">
          {setupToken && (
            <div className="rounded-lg bg-[var(--green-light)]/60 border border-[var(--green)]/30 px-3 py-2 text-xs text-[var(--green)] font-medium">
              48-hour onboarding token detected from link.
            </div>
          )}
          <div>
            <label htmlFor="agency-name" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Agency Name</label>
            <input
              id="agency-name"
              className="gk-input"
              value={agencyName}
              onChange={(e) => setAgencyName(e.target.value)}
              placeholder="Registered coaching / agency name"
            />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="agency-contact" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Contact Person</label>
              <input
                id="agency-contact"
                className="gk-input"
                value={contactPerson}
                onChange={(e) => setContactPerson(e.target.value)}
                placeholder="Primary contact name"
              />
            </div>
            <div>
              <label htmlFor="agency-city" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Locked City</label>
              <select
                id="agency-city"
                className="gk-input"
                value={cityId}
                onChange={(e) => setCityId(e.target.value)}
              >
                {cities.length === 0 ? (
                  <option value="">No active cities available</option>
                ) : (
                  cities.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))
                )}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="agency-address" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
              Business Address (admin-only record, not shown publicly)
            </label>
            <textarea
              id="agency-address"
              className="gk-input min-h-[64px]"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Office / coaching centre address"
            />
          </div>
          <div>
            <label htmlFor="agency-gstin" className="text-xs font-semibold text-[var(--dark3)] block mb-1">
              GSTIN (optional for MVP — 15-character format)
            </label>
            <input
              id="agency-gstin"
              className="gk-input font-mono uppercase"
              value={gstin}
              maxLength={15}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              placeholder="27AABCU9603R1ZM"
            />
            {gstin && (
              <div className={`mt-1 text-[11px] font-semibold ${validGstin ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
                {validGstin
                  ? "✓ Valid 15-character GSTIN format"
                  : "✗ Invalid GSTIN format (e.g. 27AABCU9603R1ZM)"}
              </div>
            )}
          </div>
          <button
            type="submit"
            disabled={submitting || !validGstin}
            className="gk-btn-primary text-xs"
          >
            {submitting ? "Activating…" : "Complete Agency Setup"}
          </button>
        </form>
      )}
    </div>
  );
}
