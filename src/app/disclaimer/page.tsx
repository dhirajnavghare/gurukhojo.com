import React from "react";
import { PageHeader } from "@/components/PageHeader";

export const metadata = {
  title: "Disclaimer",
  description: "Service limitations, verification scope, and preview data disclaimer for GuruKhojo.",
  alternates: { canonical: "/disclaimer" },
  openGraph: {
    url: "/disclaimer",
    title: "Disclaimer | GuruKhojo",
    description: "Service limitations, verification scope, and preview data disclaimer for GuruKhojo.",
  },
};

export default function DisclaimerPage() {
  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Disclaimer"
        description="Important limitations about platform listings, verification, payments, and preview data."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Disclaimer" }]}
      />

      <div className="gk-card p-6 space-y-4 text-sm text-[var(--dark3)] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">1. Preview / Sample Data Notice</h2>
          <p>
            When preview/demo mode is explicitly enabled (<code>NEXT_PUBLIC_USE_MOCK_FALLBACK=true</code>) without a live MySQL database configured, sample names, tutor profiles, ratings, counts, and lead entries may be displayed solely for demonstration and testing purposes. In production fail-closed mode, unconfigured database endpoints return HTTP <code>503</code> instead of sample listings.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">2. Scope of &ldquo;Verified&rdquo; Profiles &amp; Child Safeguarding</h2>
          <p>
            A &ldquo;Verified&rdquo; label on a live listing indicates only that a platform reviewer completed the platform&apos;s onboarding review process for submitted profile fields at the time of review. It is <strong>not</strong> a government accreditation, police background check, statutory certification, or guarantee of teaching ability, safety, or conduct. Parents and guardians should exercise independent judgment before in-person tuition — especially for students under 18, we recommend checking credentials directly, holding offline sessions in a common household area with a parent/guardian present, and immediately contacting local police or Childline (<strong>1098</strong>) in any emergency involving a minor.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">3. No Educational or Financial Guarantee</h2>
          <p>
            GuruKhojo makes no guarantee regarding exam results, admission outcomes, tutor availability, response times, or fee agreements. Fees and schedules are agreed directly between families and tutors.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">4. Not Legal Advice</h2>
          <p>
            Information published on legal, privacy, or compliance pages within this platform is provided for general operational transparency and does not constitute formal legal advice or legal certification.
          </p>
        </section>
      </div>
    </div>
  );
}
