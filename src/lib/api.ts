import {
  ApiErrorEnvelope,
  OtpPurpose,
  SearchDataResponse,
  SearchResults,
  TeachingMode,
  TutorCard,
} from "./types";
import {
  MOCK_AREAS,
  MOCK_SUBJECT_HIERARCHY,
  MOCK_TUTORS,
} from "./mock-data";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";
const ALLOW_FALLBACK =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true";

function shouldUseFallback(err: unknown): boolean {
  if (!ALLOW_FALLBACK) return false;
  // Never mask real 4xx validation, auth, CSRF, conflict, or rate-limit errors with fake data.
  if (err instanceof ApiClientError) {
    return err.status === 503;
  }
  return true;
}

export class ApiClientError extends Error {
  status: number;
  envelope?: ApiErrorEnvelope;

  constructor(status: number, message: string, envelope?: ApiErrorEnvelope) {
    super(message);
    this.status = status;
    this.envelope = envelope;
  }
}

async function apiFetch<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  const hasBody = options?.body !== undefined && options?.body !== null;
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "same-origin",
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(options?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let envelope: ApiErrorEnvelope | undefined;
    try {
      envelope = (await res.json()) as ApiErrorEnvelope;
    } catch {
      // ignore non-JSON error
    }
    throw new ApiClientError(
      res.status,
      envelope?.message || `HTTP ${res.status}`,
      envelope
    );
  }
  return (await res.json()) as T;
}

/** GET /api/v1/search/data — 4-tier subjects + active areas (no lat/lng) */
export async function fetchSearchData(): Promise<{
  data: SearchDataResponse;
  source: "api" | "demo";
}> {
  try {
    const data = await apiFetch<SearchDataResponse>("/search/data");
    return { data, source: "api" };
  } catch (err) {
    if (!shouldUseFallback(err)) throw err;
    return {
      data: {
        categories: MOCK_SUBJECT_HIERARCHY,
        areas: MOCK_AREAS,
      },
      source: "demo",
    };
  }
}

/** GET /api/v1/search/tutors — Verified-only, composite score ranked */
export async function searchTutors(params: {
  category_id?: string;
  board_id?: string;
  subject_id?: string;
  level_id?: string;
  city_id?: string;
  area_id?: string;
  mode?: TeachingMode | "";
  sort?: "BEST" | "RESPONSE" | "DISTANCE" | "EXPERIENCE";
  available_only?: boolean;
  q?: string;
  cursor?: string;
  limit?: number;
}): Promise<{ data: SearchResults; source: "api" | "demo" }> {
  const qs = new URLSearchParams();
  if (params.category_id) qs.set("category_id", params.category_id);
  if (params.board_id) qs.set("board_id", params.board_id);
  if (params.subject_id) qs.set("subject_id", params.subject_id);
  if (params.level_id) qs.set("level_id", params.level_id);
  if (params.city_id) qs.set("city_id", params.city_id);
  if (params.area_id) qs.set("area_id", params.area_id);
  if (params.mode) qs.set("mode", params.mode);
  if (params.sort && params.sort !== "BEST") qs.set("sort", params.sort);
  if (params.available_only) qs.set("available_only", "1");
  if (params.q?.trim()) qs.set("q", params.q.trim());
  if (params.cursor) qs.set("cursor", params.cursor);
  if (params.limit) qs.set("limit", String(params.limit));

  try {
    const query = qs.toString();
    const data = await apiFetch<SearchResults>(
      query ? `/search/tutors?${query}` : "/search/tutors"
    );
    return { data, source: "api" };
  } catch (err) {
    if (!shouldUseFallback(err)) throw err;

    const selectedArea = MOCK_AREAS.find((a) => a.id === params.area_id);
    const cityAreaNames = params.city_id
      ? new Set(MOCK_AREAS.filter((a) => a.city_id === params.city_id).map((a) => a.name))
      : null;
    const allowedLevelIds = (() => {
      if (!params.category_id && !params.board_id) return null;
      const set = new Set<string>();
      for (const cat of MOCK_SUBJECT_HIERARCHY) {
        if (params.category_id && cat.id !== params.category_id) continue;
        for (const board of cat.boards) {
          if (params.board_id && board.id !== params.board_id) continue;
          for (const lvl of board.levels) set.add(lvl.id);
        }
      }
      return set;
    })();
    const qRawLower = (params.q || "").trim().toLowerCase();
    const aliasMap: Record<string, string> = {
      maths: "math",
      sci: "science",
      phy: "physics",
      chem: "chemistry",
      bio: "biology",
      eng: "english",
      sst: "social",
      cs: "computer",
    };
    const qLower = aliasMap[qRawLower] ?? qRawLower;
    const filtered = MOCK_TUTORS.filter((t) => {
      if (!t.is_verified) return false;
      if (allowedLevelIds && !t.subjects.some((s) => allowedLevelIds.has(s.level_id))) return false;
      if (params.subject_id) {
        const matchesSubj = t.subjects.some((s) => {
          const okSub = s.subject_id === params.subject_id;
          const okLvl = !params.level_id || s.level_id === params.level_id;
          return okSub && okLvl;
        });
        if (!matchesSubj) return false;
      } else if (params.level_id) {
        if (!t.subjects.some((s) => s.level_id === params.level_id)) return false;
      }
      if (cityAreaNames && !t.service_areas.some((a) => cityAreaNames.has(a))) {
        return false;
      }
      if (selectedArea && !t.service_areas.includes(selectedArea.name)) {
        return false;
      }
      if (params.mode && params.mode !== "BOTH") {
        if (t.teaching_mode !== "BOTH" && t.teaching_mode !== params.mode) {
          return false;
        }
      }
      if (params.available_only && t.availability_status !== "AVAILABLE") {
        return false;
      }
      if (qLower) {
        const hit =
          t.full_name.toLowerCase().includes(qLower) ||
          t.stream.toLowerCase().includes(qLower) ||
          t.bio.toLowerCase().includes(qLower) ||
          t.service_areas.some((a) => a.toLowerCase().includes(qLower)) ||
          t.subjects.some((s) => s.subject_name.toLowerCase().includes(qLower));
        if (!hit) return false;
      }
      return true;
    }).sort((a, b) => {
      if (params.sort === "RESPONSE") return b.response_rate - a.response_rate;
      if (params.sort === "DISTANCE") return (a.distance_km ?? 999) - (b.distance_km ?? 999);
      if (params.sort === "EXPERIENCE") return b.years_experience - a.years_experience;
      return b.composite_score - a.composite_score;
    });

    const offset = Math.max(0, Number.parseInt(params.cursor || "0", 10) || 0);
    const limit = Math.min(Math.max(params.limit || 20, 1), 50);
    const pageSlice = filtered.slice(offset, offset + limit);
    const hasMore = filtered.length > offset + limit;
    return {
      data: {
        tutors: pageSlice,
        next_cursor: hasMore ? String(offset + limit) : null,
        total_count: filtered.length,
      },
      source: "demo",
    };
  }
}

export async function fetchTutorProfile(
  id: string
): Promise<{ tutor: TutorCard | null; source: "api" | "demo" }> {
  try {
    const tutor = await apiFetch<TutorCard>(`/search/tutors/${encodeURIComponent(id)}`);
    return { tutor, source: "api" };
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404) {
      return { tutor: null, source: "api" };
    }
    if (!shouldUseFallback(err)) throw err;
    return {
      tutor: MOCK_TUTORS.find((t) => t.id === id) ?? null,
      source: "demo",
    };
  }
}

export interface PublicCapabilities {
  auth_mode: "EMAIL_ONLY" | "SMS_ONLY" | "EITHER" | "BOTH" | "DISABLED";
  auth_channels: Array<"EMAIL" | "SMS">;
  email_auth_enabled: boolean;
  sms_auth_enabled: boolean;
  auth_unavailable_reason: string | null;
  otp_length: number;
  otp_ttl_seconds: number;
  otp_resend_cooldown_secs: number;
  require_guardian_for_minors: boolean;
  password_auth_enabled?: boolean;
  features: Record<string, boolean>;
  regional: { timezone: string; currency: string; defaultLocale: string };
}

/** GET /api/v1/capabilities — Non-sensitive effective capabilities for adaptive UI */
export async function fetchCapabilities(): Promise<PublicCapabilities | null> {
  try {
    return await apiFetch<PublicCapabilities>("/capabilities");
  } catch {
    return null;
  }
}

/** POST /api/v1/auth/otp/request */
export async function requestOtp(
  destinationOrMobile: string,
  purpose: OtpPurpose,
  channel?: "EMAIL" | "SMS"
) {
  const isEmail = channel === "EMAIL" || (!channel && destinationOrMobile.includes("@"));
  const resolvedChannel: "EMAIL" | "SMS" = isEmail ? "EMAIL" : "SMS";
  try {
    return await apiFetch<{
      message: string;
      otp_id: string;
      channel?: "EMAIL" | "SMS";
      otp_length?: number;
      ttl_seconds?: number;
      resend_cooldown_secs?: number;
    }>("/auth/otp/request", {
      method: "POST",
      body: JSON.stringify(
        resolvedChannel === "EMAIL"
          ? { email: destinationOrMobile, channel: "EMAIL", purpose }
          : { mobile: destinationOrMobile, channel: "SMS", purpose }
      ),
    });
  } catch (err) {
    if (!shouldUseFallback(err)) throw err;
    const expected = "12345678".slice(0, 6);
    return {
      message: `Demo OTP sent via ${resolvedChannel} (use ${expected})`,
      otp_id: `demo-otp-${Date.now()}`,
      channel: resolvedChannel,
      otp_length: 6,
      ttl_seconds: 300,
      resend_cooldown_secs: 45,
    };
  }
}

/** POST /api/v1/auth/otp/verify */
export async function verifyOtp(payload: {
  mobile?: string;
  email?: string;
  channel?: "EMAIL" | "SMS";
  otp_code: string;
  secondary_otp_code?: string;
  purpose: OtpPurpose;
  consent_accepted?: boolean;
  declared_age?: number;
  guardian_mobile?: string;
  guardian_email?: string;
  guardian_channel?: "EMAIL" | "SMS";
  guardian_otp_code?: string;
  full_name?: string;
}) {
  try {
    return await apiFetch<{ token: string; user_id: string; role: string; channel?: string }>(
      "/auth/otp/verify",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  } catch (err) {
    if (!shouldUseFallback(err)) throw err;
    const expectedDemo = "12345678".slice(0, payload.otp_code.length >= 4 ? Math.min(8, payload.otp_code.length) : 6);
    if (payload.otp_code !== expectedDemo) {
      throw new ApiClientError(400, `Demo OTP is ${expectedDemo}`, {
        error_code: "OTP_INVALID",
        message: `Incorrect OTP code. In demo mode, enter ${expectedDemo}.`,
        timestamp: new Date().toISOString(),
        request_id: `req_demo_${Date.now()}`,
      });
    }
    const idSeed = payload.mobile || payload.email || "demo";
    return {
      token: `demo.jwt.${Date.now()}`,
      user_id: `usr_demo_${idSeed.slice(-4)}`,
      role: payload.purpose === "REGISTRATION" ? "TUTOR" : "STUDENT",
    };
  }
}

/** POST /api/v1/leads — Submit OTP-verified student requirement */
export async function submitStudentRequirement(payload: {
  subject_id: string;
  level_id: string;
  area_id: string;
  teaching_mode: TeachingMode;
  preferred_timing: string;
  class_frequency?: string;
  budget_min: number;
  budget_max: number;
  contact_name: string;
  contact_mobile?: string;
  contact_email?: string;
  consent_accepted: boolean;
  declared_age?: number;
}) {
  try {
    return await apiFetch<{
      requirement_id: string;
      lead_id: string;
      flagged_for_admin_review: boolean;
      estimated_wait_minutes: number;
      is_duplicate?: boolean;
    }>("/leads", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (!shouldUseFallback(err)) throw err;
    const shortId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().slice(0, 8)
        : String(Date.now()).slice(-8);
    return {
      requirement_id: `req_${shortId}`,
      lead_id: `lead-${shortId}`,
      flagged_for_admin_review: false,
      estimated_wait_minutes: 15,
    };
  }
}
