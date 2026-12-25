import React from "react";
import Link from "next/link";
import { Lock, ShieldCheck, Database, Cookie, AlertTriangle, Mail } from "lucide-react";

export const metadata = {
  title: "Privacy Policy — GuruKhojo",
  description: "How GuruKhojo collects, uses, stores, retains, and deletes personal data.",
};

export default function PrivacyNoticePage() {
  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">Privacy Policy</h1>
        <p className="text-xs text-[var(--mid)] mt-1">
          Last updated: 25 December 2026 · Drafted to reflect actual application behavior. This notice is not a legal certification; consult a qualified Indian lawyer before commercial launch.
        </p>
      </div>

      <div className="gk-card p-5 space-y-2 text-xs text-[var(--dark3)] leading-relaxed">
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
            When deployed with a live database, structured data is stored in MySQL on Hostinger web hosting. Confirm your chosen Hostinger datacenter region in hPanel before launch. Any external object storage (such as S3), SMS gateway (such as MSG91), or virus scanner (such as ClamAV) is used only if explicitly configured by the operator.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <Lock className="w-4 h-4 text-[var(--green)]" />
            3. Sensitive IDs &amp; Redaction
          </div>
          <p className="text-xs text-[var(--dark3)] leading-relaxed">
            Tutors are instructed not to share unredacted government ID numbers in text fields, bios, or messages. The application attempts to mask 12-digit patterns in complaint and privacy submissions and hashes OTPs with SHA-256 + salt. Do not upload sensitive identity documents until encrypted private storage and malware scanning are configured in production.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <ShieldCheck className="w-4 h-4 text-[var(--blue)]" />
            4. Data Minimisation &amp; Sharing
          </div>
          <p className="text-xs text-[var(--dark3)] leading-relaxed">
            Public tutor search requires no account or login and does not expose exact GPS coordinates (`lat`/`lng`). When a student submits a tuition requirement, contact details (name and mobile) are intended to be shared only with the tutor who accepts the lead, or with authorized platform administration for resolving unmatched or escalated requests.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <Cookie className="w-4 h-4 text-[var(--amber)]" />
            5. Cookies &amp; Local Storage
          </div>
          <p className="text-xs text-[var(--dark3)] leading-relaxed">
            This application uses only essential session storage/cookies (specifically the <code>gk_jwt</code> HTTP-only cookie and optional local token storage for authenticated API calls). It does <strong>not</strong> load third-party advertising trackers, remarketing pixels, or behavioral analytics scripts.
          </p>
        </div>
      </div>

      <div className="gk-card p-5 space-y-3 text-xs text-[var(--dark3)] leading-relaxed">
        <h2 className="text-sm font-bold text-[var(--dark)]">
          6. What Data We Collect &amp; Why
        </h2>
        <ul className="list-disc pl-5 space-y-1">
          <li><strong>Anonymous visitors:</strong> No account, no login, and no personal profile data stored by the platform.</li>
          <li><strong>Students / Parents submitting a requirement:</strong> Name, mobile number, subject/level/area selection, preferred mode/timing, budget range, declared age (for minor-consent checks), and consent timestamp.</li>
          <li><strong>Tutors:</strong> Mobile number, full name, bio, experience, stream, subjects, service areas (area names), teaching mode, availability, busy slots, and profile/qualification records submitted for review.</li>
          <li><strong>Security &amp; Audit logs:</strong> IP address, user agent, session hashes, and append-only audit/consent events to prevent abuse and satisfy legal recordkeeping.</li>
        </ul>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2">
          7. Children&apos;s Data &amp; Parental Consent
        </h2>
        <p>
          If a student declares an age under 18, parent/guardian mobile verification and consent are requested before submitting a requirement. Guardian mobile numbers in consent logs are stored only as SHA-256 hashes. Note: if you launch publicly to minors, review applicable DPDP Act 2023 rules and commencement notifications with an Indian privacy lawyer.
        </p>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2">
          8. Retention, Deletion &amp; Data Rights
        </h2>
        <p>
          You may request access to your data, correction, account erasure, or raise a privacy grievance via the{" "}
          <Link href="/data-rights" className="text-[var(--brand)] font-semibold underline">
            Data &amp; Privacy Rights
          </Link>{" "}
          page. Expired/used OTP records are cleared via scheduled cleanup. Platform policy targets anonymisation or deletion of closed lead contact details after 12 months, subject to any legal retention requirement.
        </p>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 text-[var(--amber)]" />
          9. Security Incidents &amp; Breach Response
        </h2>
        <p>
          If a personal data breach is confirmed, the operator intends to investigate promptly, contain exposure, and notify affected users and relevant authorities as required by applicable Indian law (including the Digital Personal Data Protection Act, 2023 and CERT-In directions where applicable).
        </p>

        <h2 className="text-sm font-bold text-[var(--dark)] pt-2 flex items-center gap-1.5">
          <Mail className="w-4 h-4 text-[var(--brand)]" />
          10. Contact &amp; Grievance Officer
        </h2>
        <p>
          Before opening the website to real users, replace the placeholders below in the{" "}
          <Link href="/contact" className="text-[var(--brand)] font-semibold underline">
            Contact &amp; Grievance Page
          </Link>{" "}
          with your actual name, city, and monitored email address.
        </p>
      </div>
    </div>
  );
}
