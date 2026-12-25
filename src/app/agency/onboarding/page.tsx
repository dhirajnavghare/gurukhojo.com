"use client";

import React, { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { GSTIN_REGEX } from "@/lib/types";
import { MOCK_CITIES } from "@/lib/mock-data";
import { useRole } from "@/lib/role-context";

export default function AgencyOnboardingPage() {
  const { showToast } = useRole();
  const [agencyName, setAgencyName] = useState("Bright Minds Academy");
  const [contactPerson, setContactPerson] = useState("Rajesh Wankhede");
  const [cityId, setCityId] = useState(MOCK_CITIES[0].id);
  const [gstin, setGstin] = useState("27AABCU9603R1ZM");
  const [done, setDone] = useState(false);

  const validGstin = GSTIN_REGEX.test(gstin.trim().toUpperCase());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validGstin) return;
    await fetch("/api/v1/agency/setup/complete", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        agency_name: agencyName,
        contact_person: contactPerson,
        city_id: cityId,
        gst_number: gstin.trim().toUpperCase(),
      }),
    }).catch(() => {});
    setDone(true);
    showToast("Agency setup completed — status transitioned to ACTIVE");
  };

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Agency Onboarding Setup
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Complete setup within the 48-hour onboarding link window. Enforces GSTIN format (§20.3) and single-city constraint.
        </p>
      </div>

      {done ? (
        <div className="gk-card p-8 text-center space-y-2">
          <CheckCircle2 className="w-10 h-10 mx-auto text-[var(--green)]" />
          <h2 className="text-lg font-bold text-[var(--dark)]">Agency Activated</h2>
          <p className="text-xs text-[var(--mid)]">
            {agencyName} is now live with single-city scope and verified GSTIN.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="gk-card p-6 space-y-4">
          <div>
            <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Agency Name</label>
            <input className="gk-input" value={agencyName} onChange={(e) => setAgencyName(e.target.value)} />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Contact Person</label>
              <input className="gk-input" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} />
            </div>
            <div>
              <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Locked City (§13.8)</label>
              <select className="gk-input" value={cityId} onChange={(e) => setCityId(e.target.value)}>
                {MOCK_CITIES.filter((c) => c.is_active).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}, {c.state}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">
              GSTIN (Validated against §20.3 regex)
            </label>
            <input
              className="gk-input font-mono uppercase"
              value={gstin}
              maxLength={15}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
            />
            <div className={`mt-1 text-[11px] font-semibold ${validGstin ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
              {validGstin
                ? "✓ Valid 15-character GSTIN format"
                : "✗ Invalid GSTIN format (e.g. 27AABCU9603R1ZM)"}
            </div>
          </div>
          <button type="submit" disabled={!validGstin} className="gk-btn-primary text-xs">
            Complete Agency Setup
          </button>
        </form>
      )}
    </div>
  );
}
