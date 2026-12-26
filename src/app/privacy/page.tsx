import React from "react";
import Link from "next/link";
import { Lock, ShieldCheck, Database, Cookie, AlertTriangle, Mail } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";

export const metadata = {
  title: "Privacy Policy",
  description: "How GuruKhojo collects, uses, stores, retains, and deletes personal data.",
  alternates: { canonical: "/privacy" },
  openGraph: {
    url: "/privacy",
    title: "Privacy Policy | GuruKhojo",
    description: "How GuruKhojo collects, uses, stores, retains, and deletes personal data.",
  },
};

export default function PrivacyNoticePage() {
  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Privacy Policy"
        description="Last updated: 25 December 2026 · Plain-language privacy notice reflecting actual platform practices."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Privacy Policy" }]}
      />

      <div className="rounded-xl bg-[var(--brand-pale)] border border-[var(--brand)]/20 p-4 text-sm text-[var(--dark3)] leading-relaxed">
        <strong>In short:</strong> Browse freely without an account. We never sell your data, show ad trackers, or publish your phone number — contact details are shared only after a tutor accepts your tuition request.
      </div>

      <div className="gk-card p-5 space-y-2 text-sm text-[var(--dark3)] leading-relaxed">
        <h2 className="text-sm font-bold text-[var(--dark)]">1. Who Operates This Platform</h2>
        <p>
          GuruKhojo (gurukhojo.com) is currently operated as an independent, unregistered individual-run online platform (sole proprietor / individual operator model) in Maharashtra, India. It is not a registered company (Pvt. Ltd.), LLP, or partnership, and does not claim registered trademark (®) status unless and until formally registered.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <Database className="w-4 h-4 text-[var(--brand)]" />
            2. Hosting &amp; Storage
          </div>
          <p className="text-xs text-[var(--dark3)] leading-relaxed">
            Account profiles, requirements, and platform records are stored in a managed database hosted on Hostinger web hosting. External email, SMS, file storage, or malware-scanning providers are engaged only when enabled for platform operations.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <Lock className="w-4 h-4 text-[var(--green)]" />
            3. Sensitive IDs &amp; Security
          </div>
          <p className="text-xs text-[var(--dark3)] leading-relaxed">
            Please do not share unredacted government ID numbers in bios, messages, or complaints. We mask 12-digit ID patterns in complaint and privacy submissions and protect verification codes and guardian contact numbers using keyed cryptographic hashing (HMAC-SHA-256) with a server-side secret. Uploaded verification files are stored privately and served only to authorized reviewers.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <ShieldCheck className="w-4 h-4 text-[var(--blue)]" />
            4. Data Minimisation &amp; Sharing
          </div>
          <p className="text-xs text-[var(--dark3)] leading-relaxed">
            Public tutor search requires no account or login and displays area names only — never exact geographic coordinates. When a student submits a tuition requirement, contact details (name and email/mobile) are shared only with the tutor who accepts the request, or with platform administration to handle unmatched or escalated requests.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <Cookie className="w-4 h-4 text-[var(--amber)]" />
            5. Cookies &amp; Tracking
          </div>
          <p className="text-xs text-[var(--dark3)] leading-relaxed">
            This website uses only essential HTTP-only session cookies for signed-in users and local preferences (such as theme and saved shortlist). It does <strong>not</strong> load third-party advertising trackers, remarketing pixels, or behavioral analytics scripts.
          </p>
        </div>
      </div>

      <div className="gk-card p-5 sm:p-6 space-y-3 text-sm text-[var(--dark3)] leading-relaxed">
        <h2 className="text-sm font-bold text-[var(--dark)]">
          6. What Data We Collect &amp; Why
        </h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Anonymous visitors:</strong> No account, no login, and no personal profile data stored by the platform.</li>
          <li><strong>Students / Parents submitting a requirement:</strong> Name, email address and/or mobile number, subject/level/area selection, preferred mode/timing, budget range, declared age (for minor-consent checks), and consent timestamp.</li>
          <li><strong>Tutors:</strong> Email address and/or mobile number, full name, bio, experience, stream, subjects, service areas (area names), teaching mode, availability, busy slots, and profile/qualification records submitted for review.</li>
          <li><strong>Security &amp; Audit logs:</strong> IP address, user agent, session hashes, and append-only audit/consent events to prevent abuse and satisfy legal recordkeeping.</li>
        </ul>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2">
          7. Children&apos;s Data &amp; Parental Consent
        </h2>
        <p>
          If a student declares an age under 18, parent or guardian email/mobile verification and consent are required before submitting a requirement. Guardian email addresses and mobile numbers in consent records are stored only as keyed cryptographic hashes (HMAC-SHA-256) so raw guardian contact details are never stored in consent history.
        </p>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2">
          8. Retention, Deletion &amp; Data Rights
        </h2>
        <p>
          Under the Digital Personal Data Protection Act, 2023 and the DPDP Rules, 2025 (G.S.R. 846(E), notified 13 November 2025 — with Rules 1, 2, 17–21 active immediately, Rule 4 Consent Managers active 13 November 2026, and full substantive Data Fiduciary obligations in Rules 3, 5–16, 22, and 23 commencing 13 May 2027), you may request access to your personal data, correction, completion, account erasure, consent withdrawal, or raise a grievance via the{" "}
          <Link href="/data-rights" className="text-[var(--brand)] font-semibold underline">
            Data &amp; Privacy Rights
          </Link>{" "}
          page (or by contacting the operator). Where applicable under the Act, you also have the right to nominate another individual to exercise these rights in the event of death or incapacity. Expired/used OTP records are cleared via scheduled cleanup. Platform policy targets anonymisation or deletion of closed lead contact details after 12 months, subject to any legal retention requirement (including rolling 180-day ICT log retention in India where applicable under CERT-In Directions, 2022).
        </p>
        <p>
          <strong>Third-Party Processors &amp; Cross-Border Notice:</strong> Hosting, database, email (SMTP), optional SMS (MSG91), or optional cloud storage providers process data strictly to deliver platform functionality. Users should note that certain email or hosting infrastructure may route or back up technical metadata outside India unless explicitly pinned to Indian regions.
        </p>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 text-[var(--amber)]" />
          9. Security Incidents &amp; Breach Response
        </h2>
        <p>
          If a personal data breach or reportable cybersecurity incident is confirmed, the operator intends to investigate promptly, contain exposure, and notify affected users, the Data Protection Board of India (once substantive breach-notification rules commence on 13 May 2027), and CERT-In within <strong>6 hours</strong> of detection where applicable under CERT-In Directions, 2022.
        </p>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2 flex items-center gap-1.5">
          <Mail className="w-4 h-4 text-[var(--brand)]" />
          10. Contact &amp; Grievance Officer
        </h2>
        <p>
          For privacy questions, corrections, or grievances, reach out through our{" "}
          <Link href="/contact" className="text-[var(--brand)] font-semibold underline">
            Contact &amp; Grievance page
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
