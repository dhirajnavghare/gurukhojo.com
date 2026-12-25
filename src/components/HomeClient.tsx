"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  Lock,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";
import { useRole } from "@/lib/role-context";
import { StatusBadge } from "@/components/StatusBadge";

export function HomeClient() {
  const { setRole, studentSessionMode } = useRole();
  const isPreviewMode = process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK !== "false";

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="gk-card p-6 sm:p-10 bg-gradient-to-br from-[var(--white)] via-[var(--surface)] to-[var(--brand-pale)]">
        <div className="flex flex-col lg:flex-row lg:items-center gap-8">
          <div className="flex-1 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--brand-light)] text-[var(--brand)] text-xs font-semibold border border-[var(--brand)]/20">
              <Sparkles className="w-3.5 h-3.5" />
              {isPreviewMode
                ? "Pre-Launch Preview · Nagpur & Amravati"
                : "Local Tutor Discovery · Nagpur & Amravati"}
            </div>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--dark)] leading-tight">
              Find <span className="text-[var(--brand)]">Local Tutors</span> Without Sharing Your Number Upfront
            </h1>

            <p className="text-sm sm:text-base text-[var(--mid)] max-w-2xl leading-relaxed">
              Browse tutors anonymously by subject, board, class, and area.
              Verify your mobile number via one-time code only when you are ready to post a requirement — contact details stay hidden until a tutor accepts.
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link href="/search" className="gk-btn-primary px-5 py-2.5">
                <Search className="w-4 h-4" />
                Find Tutors
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link href="/auth" className="gk-btn-outline px-5 py-2.5">
                <Smartphone className="w-4 h-4" />
                Verify Mobile (OTP)
              </Link>
              <Link
                href="/tutor/wizard"
                onClick={() => setRole("TUTOR")}
                className="gk-btn-outline px-5 py-2.5"
              >
                <UserCheck className="w-4 h-4" />
                Join as a Tutor
              </Link>
            </div>
          </div>

          <div className="lg:w-72 shrink-0 flex flex-col items-center justify-center p-6 rounded-2xl bg-[var(--white)] border border-[var(--border)] shadow-xs">
            <Image
              src="/logo.png"
              alt="GuruKhojo Logo"
              width={200}
              height={130}
              className="w-44 h-auto object-contain"
              priority
            />
            <div className="mt-4 w-full grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg bg-[var(--surface)] p-2.5 border border-[var(--border)]">
                <div className="text-lg font-bold text-[var(--brand)]">
                  {isPreviewMode ? "Preview" : "2 Cities"}
                </div>
                <div className="text-[10px] font-medium text-[var(--mid)]">
                  {isPreviewMode ? "Sample Listings" : "Nagpur & Amravati"}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--surface)] p-2.5 border border-[var(--border)]">
                <div className="text-lg font-bold text-[var(--green)]">30m</div>
                <div className="text-[10px] font-medium text-[var(--mid)]">
                  Response Window
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Trust strip */}
        <div className="mt-8 pt-6 border-t border-[var(--border)] grid sm:grid-cols-3 gap-4">
          <div className="space-y-1">
            <div className="text-sm font-bold text-[var(--dark)]">
              Reviewed Listings Only
            </div>
            <p className="text-xs text-[var(--mid)]">
              Only active tutor profiles that have completed onboarding review appear in public search results.
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-sm font-bold text-[var(--dark)]">
              24-Hour Verified Session
            </div>
            <p className="text-xs text-[var(--mid)]">
              Mobile verification unlocks requirement submission with explicit consent and guardian verification for students under 18.
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-sm font-bold text-[var(--dark)]">
              Hidden Contact Details
            </div>
            <p className="text-xs text-[var(--mid)]">
              Area names only — your phone number stays private until a tutor accepts your request.
            </p>
          </div>
        </div>
      </section>

      {/* Current Session Summary (when signed in) */}
      {studentSessionMode !== "ANONYMOUS" && (
        <div className="rounded-xl bg-[var(--blue-light)]/70 border border-[var(--blue)]/20 px-4 py-3 text-xs text-[var(--dark3)] flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong className="text-[var(--blue)]">Active session:</strong>{" "}
            {studentSessionMode === "OTP_TEMP"
              ? "Verified session active. You can submit tuition requirements."
              : "Signed-in student account active. Contact details are pre-filled."}
          </div>
          <StatusBadge variant="blue">{studentSessionMode}</StatusBadge>
        </div>
      )}

      {/* 3 Ways to Use GuruKhojo */}
      <section className="grid md:grid-cols-3 gap-4">
        <div className="gk-card p-5 space-y-2">
          <StatusBadge variant="gray">Step 1</StatusBadge>
          <h2 className="text-base font-bold text-[var(--dark)]">
            Browse Anonymously
          </h2>
          <p className="text-xs text-[var(--mid)] leading-relaxed">
            Search tutors freely with no account, login, or tracking cookies. Filter by subject, board, class, teaching mode, and area.
          </p>
          <Link href="/search" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] pt-1 hover:underline">
            Explore Tutors <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="gk-card p-5 space-y-2">
          <StatusBadge variant="brand">Step 2</StatusBadge>
          <h2 className="text-base font-bold text-[var(--dark)]">
            Verify Your Mobile
          </h2>
          <p className="text-xs text-[var(--mid)] leading-relaxed">
            Complete a quick 6-digit verification code to start a 24-hour session and share your tuition requirement safely.
          </p>
          <Link href="/auth" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] pt-1 hover:underline">
            Verify Mobile <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="gk-card p-5 space-y-2">
          <StatusBadge variant="green">Step 3</StatusBadge>
          <h2 className="text-base font-bold text-[var(--dark)]">
            Track Your Request
          </h2>
          <p className="text-xs text-[var(--mid)] leading-relaxed">
            Save your preferred area, track requirement progress from match to demo class, and manage your privacy rights anytime.
          </p>
          <Link
            href="/student"
            onClick={() => setRole("STUDENT")}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] pt-1 hover:underline"
          >
            Open Student Portal <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      {/* Role Portal Jump Grid (preview/dev mode only) */}
      {isPreviewMode && (
        <section className="gk-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[var(--dark)]">
                Preview Role Workspaces
              </h2>
              <p className="text-xs text-[var(--mid)]">
                Shown in preview mode only. Live deployments require sign-in for each workspace.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <Link href="/privacy" className="inline-flex items-center gap-1 text-[var(--mid)] hover:text-[var(--brand)]">
                <Lock className="w-3.5 h-3.5" /> Privacy Policy
              </Link>
              <Link href="/data-rights" className="inline-flex items-center gap-1 text-[var(--mid)] hover:text-[var(--brand)]">
                <ShieldCheck className="w-3.5 h-3.5" /> Data Rights
              </Link>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Link
              href="/admin"
              onClick={() => setRole("MAIN_ADMIN")}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--brand)] transition-colors"
            >
              <div className="text-xs font-bold text-[var(--brand)]">Admin</div>
              <div className="mt-1 text-sm font-bold text-[var(--dark)]">KPI &amp; Governance</div>
              <p className="mt-1 text-xs text-[var(--mid)]">Verification queue, lead management, cities, and audit trail.</p>
            </Link>
            <Link
              href="/staff"
              onClick={() => setRole("STAFF")}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--brand)] transition-colors"
            >
              <div className="text-xs font-bold text-[var(--amber)]">Staff</div>
              <div className="mt-1 text-sm font-bold text-[var(--dark)]">Document Review</div>
              <p className="mt-1 text-xs text-[var(--mid)]">Manual ID redaction review queue.</p>
            </Link>
            <Link
              href="/agency"
              onClick={() => setRole("AGENCY_ADMIN")}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--brand)] transition-colors"
            >
              <div className="text-xs font-bold text-[var(--purple)]">Agency</div>
              <div className="mt-1 text-sm font-bold text-[var(--dark)]">Agency Portal</div>
              <p className="mt-1 text-xs text-[var(--mid)]">Tutor roster, lead routing, and staff accounts.</p>
            </Link>
            <Link
              href="/tutor"
              onClick={() => setRole("TUTOR")}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--brand)] transition-colors"
            >
              <div className="text-xs font-bold text-[var(--green)]">Tutor</div>
              <div className="mt-1 text-sm font-bold text-[var(--dark)]">Tutor Dashboard</div>
              <p className="mt-1 text-xs text-[var(--mid)]">Lead requests, profile setup, and busy schedule.</p>
            </Link>
          </div>
        </section>
      )}

      <div className="text-center text-[11px] text-[var(--mid)] py-2">
        <span className="inline-flex items-center gap-1">
          <Users className="w-3.5 h-3.5" /> Independent individual-operated platform in Maharashtra, India
          {isPreviewMode ? " · Sample data shown in preview mode." : "."}
        </span>
      </div>
    </div>
  );
}
