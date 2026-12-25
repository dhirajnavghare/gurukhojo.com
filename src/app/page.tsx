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

export default function HomePage() {
  const { setRole, studentSessionMode } = useRole();

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="gk-card p-6 sm:p-10 bg-gradient-to-br from-[var(--white)] via-[var(--surface)] to-[var(--brand-pale)]">
        <div className="flex flex-col lg:flex-row lg:items-center gap-8">
          <div className="flex-1 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--brand-light)] text-[var(--brand)] text-xs font-semibold border border-[var(--brand)]/20">
              <Sparkles className="w-3.5 h-3.5" />
              Verified Tutor Marketplace · Nagpur &amp; Amravati
            </div>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--dark)] leading-tight">
              Find <span className="text-[var(--brand)]">Verified Local Tutors</span> Without Sharing Your Number Upfront
            </h1>

            <p className="text-sm sm:text-base text-[var(--mid)] max-w-2xl leading-relaxed">
              Browse verified tutors anonymously by subject, board, class, and area.
              Verify your mobile via OTP only when you are ready to post a requirement — contact details stay hidden until a tutor accepts.
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link href="/search" className="gk-btn-primary px-5 py-2.5">
                <Search className="w-4 h-4" />
                Find Verified Tutors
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
                <div className="text-lg font-bold text-[var(--brand)]">Demo</div>
                <div className="text-[10px] font-medium text-[var(--mid)]">
                  Preview Mode Data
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
              Verified Only Search
            </div>
            <p className="text-xs text-[var(--mid)]">
              Only <code className="text-[11px]">ACTIVE</code> + <code className="text-[11px]">is_verified = true</code> tutors appear in public search results.
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-sm font-bold text-[var(--dark)]">
              24-Hour OTP Session
            </div>
            <p className="text-xs text-[var(--mid)]">
              Mobile OTP unlocks lead submission with DPDP Act 2023 consent &amp; parental OTP for minors (&lt;18).
            </p>
          </div>
          <div className="space-y-1">
            <div className="text-sm font-bold text-[var(--dark)]">
              Hidden Contact Details
            </div>
            <p className="text-xs text-[var(--mid)]">
              Area names only — coordinates and phone numbers remain private until formal lead acceptance.
            </p>
          </div>
        </div>
      </section>

      {/* Current Session Summary */}
      <div className="rounded-xl bg-[var(--blue-light)]/70 border border-[var(--blue)]/20 px-4 py-3 text-xs text-[var(--dark3)] flex flex-wrap items-center justify-between gap-2">
        <div>
          <strong className="text-[var(--blue)]">Current public state:</strong>{" "}
          {studentSessionMode === "ANONYMOUS"
            ? "Anonymous browser mode is active. Search tutors freely without an account."
            : studentSessionMode === "OTP_TEMP"
            ? "Temporary 24-hour OTP session active. You can submit tuition requirements."
            : "Registered student account active. Contact details are pre-filled."}
        </div>
        <StatusBadge variant="blue">{studentSessionMode}</StatusBadge>
      </div>

      {/* 3 Student Modes */}
      <section className="grid md:grid-cols-3 gap-4">
        <div className="gk-card p-5 space-y-2">
          <StatusBadge variant="gray">Mode 1</StatusBadge>
          <h2 className="text-base font-bold text-[var(--dark)]">
            Anonymous Browser
          </h2>
          <p className="text-xs text-[var(--mid)] leading-relaxed">
            No account, no OTP, no JWT, and no personal data stored. Filter by the 4-tier subject hierarchy and compare ranked verified tutors.
          </p>
          <Link href="/search" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] pt-1 hover:underline">
            Explore Tutors <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="gk-card p-5 space-y-2">
          <StatusBadge variant="brand">Mode 2</StatusBadge>
          <h2 className="text-base font-bold text-[var(--dark)]">
            Temporary OTP Session
          </h2>
          <p className="text-xs text-[var(--mid)] leading-relaxed">
            Complete a 6-digit OTP check (5 min TTL, max 3 attempts) to receive a 24-hour session JWT for submitting up to 3 requirements/hour.
          </p>
          <Link href="/auth" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] pt-1 hover:underline">
            Verify Mobile <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="gk-card p-5 space-y-2">
          <StatusBadge variant="green">Mode 3</StatusBadge>
          <h2 className="text-base font-bold text-[var(--dark)]">
            Registered Student
          </h2>
          <p className="text-xs text-[var(--mid)] leading-relaxed">
            Save your contact details and preferred area for instant pre-fill, track all 6 lead stages, and exercise DPDP data rights anytime.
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

      {/* Role Portal Jump Grid */}
      <section className="gk-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--dark)]">
              Explore Platform Workspaces
            </h2>
            <p className="text-xs text-[var(--mid)]">
              Interactive views mapped directly to all 5 roles in Blueprint v30 &amp; backend v14
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <Link href="/privacy" className="inline-flex items-center gap-1 text-[var(--mid)] hover:text-[var(--brand)]">
              <Lock className="w-3.5 h-3.5" /> Privacy Notice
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
            <div className="text-xs font-bold text-[var(--brand)]">MAIN_ADMIN</div>
            <div className="mt-1 text-sm font-bold text-[var(--dark)]">KPI &amp; Governance</div>
            <p className="mt-1 text-xs text-[var(--mid)]">Verification queue, lead override, density caps, audit trail.</p>
          </Link>
          <Link
            href="/staff"
            onClick={() => setRole("STAFF")}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--brand)] transition-colors"
          >
            <div className="text-xs font-bold text-[var(--amber)]">STAFF</div>
            <div className="mt-1 text-sm font-bold text-[var(--dark)]">Redaction Queue</div>
            <p className="mt-1 text-xs text-[var(--mid)]">Manual Aadhaar canvas masking when OCR confidence &lt; 90%.</p>
          </Link>
          <Link
            href="/agency"
            onClick={() => setRole("AGENCY_ADMIN")}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--brand)] transition-colors"
          >
            <div className="text-xs font-bold text-[var(--purple)]">AGENCY_ADMIN</div>
            <div className="mt-1 text-sm font-bold text-[var(--dark)]">Agency Portal</div>
            <p className="mt-1 text-xs text-[var(--mid)]">Single-city tutor roster, Direct Access flag, staff limits.</p>
          </Link>
          <Link
            href="/tutor"
            onClick={() => setRole("TUTOR")}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--brand)] transition-colors"
          >
            <div className="text-xs font-bold text-[var(--green)]">TUTOR</div>
            <div className="mt-1 text-sm font-bold text-[var(--dark)]">Tutor Dashboard</div>
            <p className="mt-1 text-xs text-[var(--mid)]">30-min lead timer, 4-step wizard, busy slots &amp; update requests.</p>
          </Link>
        </div>
      </section>

      <footer className="text-center text-[11px] text-[var(--mid)] py-2">
        <span className="inline-flex items-center gap-1">
          <Users className="w-3.5 h-3.5" /> Unregistered individual-run platform · Sample figures shown when database is not connected.
        </span>
      </footer>
    </div>
  );
}
