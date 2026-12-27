"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Lock,
  MapPin,
  Send,
} from "lucide-react";
import { fetchTutorProfile } from "@/lib/api";
import { formatClassType, formatTeachingMode, type TutorCard } from "@/lib/types";
import { StatusBadge } from "@/components/StatusBadge";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { EmptyState } from "@/components/EmptyState";
import { RequirementModal } from "@/components/RequirementModal";

export function TutorProfileClient({ initialId }: { initialId?: string }) {
  const params = useParams<{ id: string }>();
  const tutorId = initialId || params?.id;
  const [tutor, setTutor] = useState<TutorCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reqOpen, setReqOpen] = useState(false);

  useEffect(() => {
    if (!tutorId) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    fetchTutorProfile(tutorId)
      .then(({ tutor: data }) => {
        if (active) setTutor(data);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setTutor(null);
        const status = (err as { status?: number })?.status;
        if (status !== 404) {
          setLoadError("Unable to load this tutor profile right now. Please try again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tutorId]);

  if (loading) {
    return (
      <div role="status" className="max-w-4xl space-y-4">
        <div className="h-4 w-48 rounded bg-[var(--surface2)] animate-pulse" />
        <div className="gk-card p-6 space-y-4 animate-pulse">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[var(--surface2)]" />
            <div className="space-y-2 flex-1">
              <div className="h-6 w-56 rounded bg-[var(--surface2)]" />
              <div className="h-4 w-72 max-w-full rounded bg-[var(--surface2)]" />
            </div>
          </div>
          <div className="h-16 rounded-lg bg-[var(--surface2)]" />
        </div>
        <span className="sr-only">Loading tutor profile…</span>
      </div>
    );
  }

  if (!tutor) {
    return (
      <div className="max-w-lg mx-auto py-8">
        <EmptyState
          title={loadError ? "Unable to Load Tutor Profile" : "Tutor Profile Not Found"}
          description={loadError || "Only verified and active tutors are visible on public profile URLs."}
          action={
            <Link href="/search" className="gk-btn-primary">
              <ArrowLeft className="w-4 h-4" /> Back to Search
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-4xl pb-20 sm:pb-0">
      <Breadcrumbs
        items={[
          { label: "Home", href: "/" },
          { label: "Find Tutors", href: "/search" },
          { label: tutor.full_name },
        ]}
      />

      <div className="gk-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-16 h-16 rounded-2xl bg-[var(--brand-solid)] text-white text-xl font-bold flex items-center justify-center shrink-0">
              {tutor.full_name
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((n) => n[0]?.toUpperCase() ?? "")
                .join("") || "T"}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-2xl font-bold text-[var(--dark)]">
                  {tutor.full_name}
                </h1>
                <StatusBadge variant="green">
                  <CheckCircle2 className="w-3 h-3" /> Verified Tutor
                </StatusBadge>
                {tutor.availability_status === "BUSY" && (
                  <StatusBadge variant="amber">Currently Busy</StatusBadge>
                )}
              </div>
              <p className="text-sm text-[var(--mid)] mt-1">
                {tutor.stream} · {tutor.years_experience} years experience ·{" "}
                {formatTeachingMode(tutor.teaching_mode)} · {formatClassType(tutor.class_type)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setReqOpen(true)}
            className="gk-btn-primary text-xs"
          >
            <Send className="w-3.5 h-3.5" />
            Post Matching Requirement
          </button>
        </div>

        <p className="text-sm text-[var(--dark3)] leading-relaxed">{tutor.bio}</p>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[var(--border)]">
          <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 text-center">
            <div className="text-xl font-extrabold text-[var(--brand)]">
              {tutor.composite_score.toFixed(1)}
            </div>
            <div className="text-xs font-semibold text-[var(--mid)]">
              Match Score
            </div>
          </div>
          <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 text-center">
            <div className="text-xl font-bold text-[var(--dark)]">
              {tutor.response_rate}%
            </div>
            <div className="text-xs font-semibold text-[var(--mid)]">
              Replies on Time
            </div>
          </div>
          <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 text-center">
            <div className="text-xl font-bold text-[var(--dark)]">
              {tutor.acceptance_rate}%
            </div>
            <div className="text-xs font-semibold text-[var(--mid)]">
              Requests Accepted
            </div>
          </div>
          <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] p-3 text-center">
            <div className="text-xl font-bold text-[var(--dark)]">
              {tutor.profile_completeness}%
            </div>
            <div className="text-xs font-semibold text-[var(--mid)]">
              Profile Complete
            </div>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-2">
          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dark3)]">
              Subjects &amp; Classes Taught
            </h2>
            <div className="flex flex-wrap gap-2">
              {tutor.subjects.map((s, idx) => (
                <span
                  key={idx}
                  className="px-2.5 py-1 rounded-lg bg-[var(--brand-pale)] border border-[var(--brand)]/20 text-xs font-medium text-[var(--brand)]"
                >
                  {s.subject_name} · {s.level_name}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--dark3)]">
              Areas Covered
            </h2>
            <div className="flex flex-wrap gap-2">
              {tutor.service_areas.map((area) => (
                <span
                  key={area}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-medium text-[var(--dark3)]"
                >
                  <MapPin className="w-3 h-3 text-[var(--brand)]" />
                  {area}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3.5 text-sm text-[var(--mid)] flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-[var(--brand)] shrink-0 mt-0.5" />
          For your safety and to stop spam calls, this tutor&apos;s phone number and email are kept private until you send a tuition request and they accept it.
        </div>
      </div>

      {/* Sticky mobile action bar so smartphone users don't have to scroll up */}
      <div className="fixed bottom-0 inset-x-0 sm:hidden bg-[var(--white)]/95 backdrop-blur border-t border-[var(--border)] px-4 py-3 z-30 flex items-center gap-3 no-print">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-[var(--dark)] truncate">{tutor.full_name}</div>
          <div className="text-xs text-[var(--mid)]">{tutor.availability_status === "BUSY" ? "Busy right now" : "Available"} · Contact protected</div>
        </div>
        <button
          type="button"
          onClick={() => setReqOpen(true)}
          className="gk-btn-primary gk-btn-sm min-h-[2.5rem] px-3.5 shrink-0"
        >
          <Send className="w-3.5 h-3.5" /> Send Request
        </button>
      </div>

      <RequirementModal
        open={reqOpen}
        onClose={() => setReqOpen(false)}
        preselectedTutorName={tutor.full_name}
        defaultSubjectId={tutor.subjects[0]?.subject_id || ""}
        defaultLevelId={tutor.subjects[0]?.level_id || ""}
        defaultMode={tutor.teaching_mode}
      />
    </div>
  );
}
