// Pure zero-dependency matching, lifecycle, upload, and compliance helpers
// Directly importable from Node test runner (node --test) and Next.js runtime.

import crypto from "node:crypto";
import type { LeadStatus } from "../types";

export interface ParsedTimingWindow {
  dayOfWeek: number | null; // 0=Sun..6=Sat; null=any day
  start: string; // HH:MM:SS
  end: string; // HH:MM:SS
}

export interface BusySlotLike {
  day_of_week: number | null;
  slot_start: string;
  slot_end: string;
}

const DAY_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

/** Great-circle distance (Haversine) in km between two WGS-84 coordinates. */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(a)));
}

function normalizeTime(rawHour: string, rawMin: string | undefined, mer?: string): string | null {
  let h = Number(rawHour);
  const m = rawMin ? Number(rawMin) : 0;
  if (!Number.isInteger(h) || !Number.isInteger(m) || m < 0 || m > 59) return null;
  if (mer) {
    const upper = mer.toUpperCase();
    if (h < 1 || h > 12) return null;
    if (upper === "PM" && h !== 12) h += 12;
    if (upper === "AM" && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
}

/**
 * Parse student preferred timing strings such as:
 * - "Mon 16:00-18:00"
 * - "Sat 4 PM - 6 PM"
 * - "17:30-19:00"
 * - "Morning" / "Afternoon" / "Evening"
 */
export function parsePreferredTiming(input: string | null | undefined): ParsedTimingWindow | null {
  if (!input || typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  let dayOfWeek: number | null = null;
  for (const [k, v] of Object.entries(DAY_MAP)) {
    if (new RegExp(`\\b${k}\\b`, "i").test(lower)) {
      dayOfWeek = v;
      break;
    }
  }

  const rangeMatch = trimmed.match(
    /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|to|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i
  );
  if (rangeMatch) {
    const startMer = rangeMatch[3] || (!rangeMatch[3] && rangeMatch[6] ? rangeMatch[6] : undefined);
    const start = normalizeTime(rangeMatch[1], rangeMatch[2], startMer);
    const end = normalizeTime(rangeMatch[4], rangeMatch[5], rangeMatch[6]);
    if (start && end && start < end) {
      return { dayOfWeek, start, end };
    }
  }

  if (lower.includes("morning")) return { dayOfWeek, start: "07:00:00", end: "11:00:00" };
  if (lower.includes("afternoon")) return { dayOfWeek, start: "12:00:00", end: "16:00:00" };
  if (lower.includes("evening")) return { dayOfWeek, start: "17:00:00", end: "20:00:00" };
  return null;
}

/** Check whether a parsed student timing overlaps any tutor busy slot (§17.4). */
export function isOverlappingBusySlot(
  pref: ParsedTimingWindow | null,
  slots: BusySlotLike[]
): boolean {
  if (!pref || slots.length === 0) return false;
  return slots.some((s) => {
    const dayMatches = s.day_of_week === null || pref.dayOfWeek === null || s.day_of_week === pref.dayOfWeek;
    if (!dayMatches) return false;
    const slotStart = s.slot_start.slice(0, 8);
    const slotEnd = s.slot_end.slice(0, 8);
    return slotStart < pref.end && slotEnd > pref.start;
  });
}

/**
 * New-tutor exploration rule (§11.3, §18.2):
 * If the top-5 pool contains no tutor with < 5 lifetime assignments,
 * replace slot 5 with a qualifying newcomer from the Stage-1 pool.
 */
export function applyExplorationSlot<T extends { tutor_id: string }>(
  topRanked: T[],
  stage1Pool: T[],
  lifetimeCounts: Map<string, number>,
  randomFn?: () => number
): T[] {
  if (topRanked.length < 5) return topRanked;
  const hasNewTutor = topRanked.some((t) => (lifetimeCounts.get(t.tutor_id) ?? 0) < 5);
  if (hasNewTutor) return topRanked;

  const topIds = new Set(topRanked.map((t) => t.tutor_id));
  const newcomers = stage1Pool.filter(
    (t) => !topIds.has(t.tutor_id) && (lifetimeCounts.get(t.tutor_id) ?? 0) < 5
  );
  if (newcomers.length === 0) return topRanked;

  const pickIndex = randomFn
    ? Math.min(newcomers.length - 1, Math.max(0, Math.floor(randomFn() * newcomers.length)))
    : crypto.randomInt(newcomers.length);
  const updated = topRanked.slice(0, 4);
  updated.push(newcomers[pickIndex]);
  return updated;
}

/** Enforce Blueprint §11.7 lead state transitions. */
export function isValidLeadTransition(
  fromStatus: LeadStatus,
  toStatus: LeadStatus,
  isAdmin: boolean
): boolean {
  if (isAdmin) return true;
  if (fromStatus === "ACCEPTED") {
    return toStatus === "DEMO_SCHEDULED" || toStatus === "CONVERTED" || toStatus === "CLOSED";
  }
  if (fromStatus === "DEMO_SCHEDULED") {
    return toStatus === "CONVERTED" || toStatus === "CLOSED";
  }
  return false;
}

/** Blueprint §12.2: Closed lead may be reopened only if student confirmed & closed < 7 days ago. */
export function canReopenLead(
  closedAt: Date | string | null | undefined,
  studentConfirmed: boolean,
  nowMs: number = Date.now()
): boolean {
  if (!studentConfirmed || !closedAt) return false;
  const closedMs = typeof closedAt === "string" ? new Date(closedAt).getTime() : closedAt.getTime();
  if (Number.isNaN(closedMs)) return false;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  return nowMs - closedMs >= 0 && nowMs - closedMs < sevenDaysMs;
}

/** Blueprint §15.2 SMS retry schedule: 30s -> 2m -> 10m -> null (fallback to in-app). */
export function computeRetryBackoffSeconds(attemptCount: number): number | null {
  if (attemptCount <= 1) return 30;
  if (attemptCount === 2) return 120;
  if (attemptCount === 3) return 600;
  return null;
}

/** Validate real uploaded file header magic bytes to block disguised executables. */
export function detectMagicBytes(buffer: Buffer | Uint8Array): "image/jpeg" | "image/png" | "application/pdf" | null {
  if (buffer.length < 4) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return "image/png";
  }
  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return "application/pdf";
  }
  return null;
}

/**
 * Exact Blueprint §2.3 profile completeness formula (all-or-nothing per step):
 * - Step 1 (25): bio + years_experience + photo_s3_key
 * - Step 2 (30): stream + at least 1 tutor_subject row
 * - Step 3 (20): teaching_mode + class_type + at least 1 service area
 * - Step 4 (25): >= 1 valid gov ID + >= 1 edu doc + >= subjectCount SUBJECT_QUALIFICATION docs
 */
export function calculateCompletenessScore(params: {
  bio: string | null | undefined;
  yearsExperience: number | null | undefined;
  photoS3Key: string | null | undefined;
  stream: string | null | undefined;
  subjectCount: number;
  teachingMode: string | null | undefined;
  classType: string | null | undefined;
  serviceAreaCount: number;
  govIdCount: number;
  eduDocCount: number;
  subjectQualDocCount: number;
  /** Optional count of distinct taught subjects that have an explicitly linked qualification doc. */
  mappedSubjectQualCount?: number;
  /** When true, require explicit per-subject mapping (subject_id) for all taught subjects. */
  enforcePerSubjectDocs?: boolean;
}): number {
  const step1 = params.bio && params.yearsExperience !== null && params.yearsExperience !== undefined && params.photoS3Key ? 25 : 0;
  const step2 = params.stream && params.subjectCount > 0 ? 30 : 0;
  const step3 = params.teachingMode && params.classType && params.serviceAreaCount > 0 ? 20 : 0;
  const subjectDocsComplete =
    params.enforcePerSubjectDocs && params.mappedSubjectQualCount !== undefined
      ? params.mappedSubjectQualCount >= params.subjectCount
      : params.subjectQualDocCount >= params.subjectCount;
  const step4 =
    params.govIdCount >= 1 &&
    params.eduDocCount >= 1 &&
    params.subjectCount > 0 &&
    subjectDocsComplete
      ? 25
      : 0;
  return step1 + step2 + step3 + step4;
}
