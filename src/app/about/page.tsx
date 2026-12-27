import React from "react";
import Link from "next/link";
import { CheckCircle2, MapPin, ShieldCheck, Users } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { buildPageMetadata } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: "About",
  description:
    "Learn how GuruKhojo helps students and parents in Nagpur and Amravati discover platform-reviewed local tutors while keeping contact details private.",
  path: "/about",
  ogTitle: "About GuruKhojo — Local Tutor Discovery Platform",
  ogDescription:
    "Privacy-first local tutor discovery serving Nagpur and Amravati, Maharashtra, India.",
});

export default function AboutPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="About GuruKhojo"
        description="GuruKhojo is an independent, privacy-first tutor discovery platform built to help families in Nagpur and Amravati find trustworthy local tutors without sharing their phone numbers publicly."
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "About" }]}
      />

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <ShieldCheck className="w-4 h-4 text-[var(--green)]" />
            Privacy Before Everything
          </div>
          <p className="text-xs sm:text-sm text-[var(--dark3)] leading-relaxed">
            Browse, filter, and compare tutors with no account required. Your phone number and email address stay hidden until you submit a requirement and a tutor formally accepts it.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <CheckCircle2 className="w-4 h-4 text-[var(--brand)]" />
            Honest Verification Review
          </div>
          <p className="text-xs sm:text-sm text-[var(--dark3)] leading-relaxed">
            Every listed tutor completes onboarding and document review before appearing in search. &ldquo;Verified Tutor&rdquo; means platform review — not a government accreditation or police background check.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <MapPin className="w-4 h-4 text-[var(--brand)]" />
            Local Focus: Nagpur &amp; Amravati
          </div>
          <p className="text-xs sm:text-sm text-[var(--dark3)] leading-relaxed">
            We launch city-by-city across Maharashtra localities covering CBSE, ICSE, and State Board classes, plus home and online tutoring formats.
          </p>
        </div>

        <div className="gk-card p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[var(--dark)]">
            <Users className="w-4 h-4 text-[var(--green)]" />
            Direct Fee Agreements
          </div>
          <p className="text-xs sm:text-sm text-[var(--dark3)] leading-relaxed">
            GuruKhojo does not collect tuition fees or charge pay-to-play coins right now. Families and tutors agree on trial classes, fees, and schedules directly.
          </p>
        </div>
      </div>

      <div className="gk-card p-5 space-y-3 text-sm text-[var(--dark3)]">
        <h2 className="text-base font-bold text-[var(--dark)]">Operator &amp; Policies</h2>
        <p className="leading-relaxed">
          GuruKhojo is operated independently in India as an intermediary discovery platform. For grievance redressal, privacy requests, or legal disclosures, please visit:
        </p>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <Link href="/search" className="gk-btn-primary px-3.5 text-xs">Find Tutors</Link>
          <Link href="/contact" className="gk-btn-outline px-3.5 text-xs">Contact &amp; Grievance</Link>
          <Link href="/privacy" className="gk-btn-outline px-3.5 text-xs">Privacy Policy</Link>
          <Link href="/terms" className="gk-btn-outline px-3.5 text-xs">Terms of Use</Link>
          <Link href="/data-rights" className="gk-btn-outline px-3.5 text-xs">Data &amp; Privacy Rights</Link>
        </div>
      </div>
    </div>
  );
}
