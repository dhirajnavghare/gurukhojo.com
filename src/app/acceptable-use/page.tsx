import React from "react";

export const metadata = {
  title: "Acceptable Use & Content Policy",
  description: "Rules for user-generated content, profiles, complaints, and platform safety.",
  alternates: { canonical: "/acceptable-use" },
  openGraph: {
    url: "/acceptable-use",
    title: "Acceptable Use & Content Policy | GuruKhojo",
    description: "Rules for user-generated content, profiles, complaints, and platform safety.",
  },
};

export default function AcceptableUsePage() {
  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Acceptable Use &amp; User-Generated Content Policy
        </h1>
        <p className="text-xs text-[var(--mid)] mt-1">
          Applies to all tutors, students, parents, agencies, and visitors submitting content or messages.
        </p>
      </div>

      <div className="gk-card p-6 space-y-4 text-xs text-[var(--dark3)] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">1. Prohibited Content &amp; Behavior</h2>
          <ul className="list-disc pl-5 space-y-1">
            <li>Submitting fake, misleading, duplicate, or spam tuition requirements or tutor profiles.</li>
            <li>Impersonating another person, school, coaching institute, agency, or government authority.</li>
            <li>Posting unredacted government identity numbers (such as raw Aadhaar numbers), bank details, or another person&apos;s private contact details in bios, feedback, or complaints.</li>
            <li>Harassment, hate speech, obscene content, threats, or unlawful activity (including content prohibited under the Information Technology Act, 2000 and IT Intermediary Guidelines Rules, 2021).</li>
            <li>Automated scraping, bypassing OTP/rate limits, probing vulnerabilities, or unauthorized access attempts.</li>
          </ul>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">2. Content Moderation &amp; Takedown</h2>
          <p>
            The platform operator reserves the right to review, hide, redact, or remove any listing, profile field, document, or feedback item that violates this policy or applicable Indian law, and to suspend or blacklist offending accounts or mobile numbers. Users may report unlawful or abusive content via the Contact &amp; Grievance page.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">3. Honest Profiles, Coaching Ads &amp; Testimonials</h2>
          <p>
            Tutors and agencies must list only qualifications, experience, and subjects they genuinely hold and teach. In line with the Central Consumer Protection Authority (CCPA) Guidelines for Prevention of Misleading Advertisement in Coaching Sector, 2024, fabricated awards, unsubstantiated rank or selection guarantees, false urgency claims, copied competitor descriptions, or displaying topper outcomes without disclosing the specific course, duration, and whether it was paid or a free test series are prohibited.
          </p>
        </section>
      </div>
    </div>
  );
}
