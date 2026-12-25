import React from "react";
import Link from "next/link";

export const metadata = {
  title: "Terms of Use",
  description: "Terms and conditions governing use of the GuruKhojo platform.",
  alternates: { canonical: "/terms" },
  openGraph: {
    url: "/terms",
    title: "Terms of Use | GuruKhojo",
    description: "Terms and conditions governing use of the GuruKhojo platform.",
  },
};

export default function TermsPage() {
  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Terms and Conditions / Terms of Use
        </h1>
        <p className="text-xs text-[var(--mid)] mt-1">
          Last updated: 25 December 2026 · Plain-language terms for an independent individual-operated platform.
        </p>
      </div>

      <div className="gk-card p-6 space-y-4 text-xs text-[var(--dark3)] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">1. Operator Identity</h2>
          <p>
            GuruKhojo (gurukhojo.com) is an independent, unregistered individual-operated website based in Maharashtra, India. It does not represent itself as a private limited company, LLP, partnership, government body, or registered trademark holder.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">2. Scope of Service (Intermediary Discovery Platform)</h2>
          <p>
            GuruKhojo provides an online discovery and lead-routing platform connecting students/parents with independent tutors and tutoring agencies. GuruKhojo does <strong>not</strong> employ tutors, conduct classes directly, set tuition fees, or guarantee academic outcomes, exam scores, attendance, or teaching quality.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">3. Eligibility, Independent Tutors &amp; Accounts</h2>
          <p>
            You must provide accurate information when registering or submitting a requirement. Users under 18 must use the platform with verifiable parent/guardian involvement and consent. Tutors and tutoring agencies listed on GuruKhojo act solely as <strong>independent service providers</strong> — never as employees, partners, or agents of GuruKhojo — and remain solely responsible for their teaching qualifications, applicable coaching-centre or local registrations (if they cross statutory student thresholds), tax/GST obligations, safe conduct around minors, and compliance with the CCPA Coaching Guidelines, 2024 on any claims they publish. Accounts may be suspended or removed for spam, abusive behavior, misrepresentation, or policy violations.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">4. Pricing, Payments, Refunds &amp; Cancellations</h2>
          <p>
            At present, GuruKhojo does <strong>not</strong> collect tuition fees or process online payments through any payment gateway on this website. All tuition fees, schedules, trial classes, refunds, and cancellations are agreed and settled directly between the student/parent and the tutor or agency. GuruKhojo is not responsible for off-platform fee disputes, though complaints may be reported for moderation.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">5. Acceptable Use &amp; Prohibited Conduct</h2>
          <p>
            Users must comply with the{" "}
            <Link href="/acceptable-use" className="text-[var(--brand)] underline font-semibold">
              Acceptable Use Policy
            </Link>
            . Fake leads, harassment, scraping, posting unredacted third-party ID documents, impersonation, and unlawful content are strictly prohibited.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">6. Limitation of Liability &amp; Statutory Rights</h2>
          <p>
            To the extent permitted by applicable law, GuruKhojo is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis and is not liable for indirect losses, off-platform arrangements, or tutor/student conduct. <strong>Nothing in these terms excludes or limits any right, remedy, or liability that cannot be excluded under Indian law</strong>, including non-waivable protections under the Consumer Protection Act, 2019 or Digital Personal Data Protection Act, 2023.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">7. Intellectual Property</h2>
          <p>
            All original platform code, layout, and content remain subject to the{" "}
            <Link href="/intellectual-property" className="text-[var(--brand)] underline font-semibold">
              Intellectual Property Notice
            </Link>
            .
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-sm font-bold text-[var(--dark)]">8. Governing Law &amp; Complaints</h2>
          <p>
            These terms are governed by the laws of India. Before initiating formal action, please contact the platform grievance contact listed on the{" "}
            <Link href="/contact" className="text-[var(--brand)] underline font-semibold">
              Contact &amp; Grievance page
            </Link>{" "}
            so concerns can be reviewed promptly.
          </p>
        </section>
      </div>
    </div>
  );
}
