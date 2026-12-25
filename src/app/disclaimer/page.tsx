import React from "react";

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
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">Disclaimer</h1>
        <p className="text-xs text-[var(--mid)] mt-1">
          Important limitations about platform listings, verification, payments, and preview data.
        </p>
      </div>

      <div className="gk-card p-6 space-y-4 text-xs text-[var(--dark3)] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">1. Preview / Sample Data Notice</h2>
          <p>
            When this website runs without a live MySQL database configured, sample names, tutor profiles, ratings, counts, and lead entries are displayed solely for demonstration and testing purposes. They do not represent real students, live tutors, actual reviews, or guaranteed service availability.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">2. Scope of &ldquo;Verified&rdquo; Profiles</h2>
          <p>
            A &ldquo;Verified&rdquo; label on a live listing indicates only that a platform reviewer completed the platform&apos;s onboarding review process for submitted profile fields at the time of review. It is <strong>not</strong> a government accreditation, police background check, statutory certification, or guarantee of teaching ability, safety, or conduct. Parents and students should exercise independent judgment, especially before offline/in-person meetings or engaging tutors for minors.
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
