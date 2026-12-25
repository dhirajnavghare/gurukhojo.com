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
  process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true";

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
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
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
    if (!ALLOW_FALLBACK) throw err;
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
  subject_id?: string;
  level_id?: string;
  area_id?: string;
  mode?: TeachingMode | "";
}): Promise<{ data: SearchResults; source: "api" | "demo" }> {
  const qs = new URLSearchParams();
  if (params.subject_id) qs.set("subject_id", params.subject_id);
  if (params.level_id) qs.set("level_id", params.level_id);
  if (params.area_id) qs.set("area_id", params.area_id);
  if (params.mode) qs.set("mode", params.mode);

  try {
    const query = qs.toString();
    const data = await apiFetch<SearchResults>(
      query ? `/search/tutors?${query}` : "/search/tutors"
    );
    return { data, source: "api" };
  } catch (err) {
    if (!ALLOW_FALLBACK) throw err;

    const selectedArea = MOCK_AREAS.find((a) => a.id === params.area_id);
    const filtered = MOCK_TUTORS.filter((t) => {
      if (!t.is_verified) return false;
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
      if (selectedArea && !t.service_areas.includes(selectedArea.name)) {
        return false;
      }
      if (params.mode && params.mode !== "BOTH") {
        if (t.teaching_mode !== "BOTH" && t.teaching_mode !== params.mode) {
          return false;
        }
      }
      return true;
    }).sort((a, b) => b.composite_score - a.composite_score);

    return {
      data: {
        tutors: filtered,
        next_cursor: null,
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
    if (!ALLOW_FALLBACK) throw err;
    return {
      tutor: MOCK_TUTORS.find((t) => t.id === id) ?? null,
      source: "demo",
    };
  }
}

/** POST /api/v1/auth/otp/request */
export async function requestOtp(mobile: string, purpose: OtpPurpose) {
  try {
    return await apiFetch<{ message: string; otp_id: string }>(
      "/auth/otp/request",
      {
        method: "POST",
        body: JSON.stringify({ mobile, purpose }),
      }
    );
  } catch (err) {
    if (!ALLOW_FALLBACK) throw err;
    return {
      message: `Demo OTP sent to +91 ${mobile} (use 123456)`,
      otp_id: `demo-otp-${Date.now()}`,
    };
  }
}

/** POST /api/v1/auth/otp/verify */
export async function verifyOtp(payload: {
  mobile: string;
  otp_code: string;
  purpose: OtpPurpose;
  consent_accepted?: boolean;
  declared_age?: number;
  guardian_mobile?: string;
  guardian_otp_code?: string;
  full_name?: string;
}) {
  try {
    return await apiFetch<{ token: string; user_id: string; role: string }>(
      "/auth/otp/verify",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  } catch (err) {
    if (!ALLOW_FALLBACK) throw err;
    if (payload.otp_code !== "123456") {
      throw new ApiClientError(400, "Demo OTP is 123456", {
        error_code: "OTP_INVALID",
        message: "Incorrect OTP code. In demo mode, enter 123456.",
        timestamp: new Date().toISOString(),
        request_id: `req_demo_${Date.now()}`,
      });
    }
    return {
      token: `demo.jwt.${Date.now()}`,
      user_id: `usr_demo_${payload.mobile.slice(-4)}`,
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
  budget_min: number;
  budget_max: number;
  contact_name: string;
  contact_mobile: string;
  consent_accepted: boolean;
  declared_age?: number;
}) {
  try {
    return await apiFetch<{
      requirement_id: string;
      lead_id: string;
      flagged_for_admin_review: boolean;
      estimated_wait_minutes: number;
    }>("/leads", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  } catch (err) {
    if (!ALLOW_FALLBACK) throw err;
    return {
      requirement_id: `req_${Math.floor(1000 + Math.random() * 9000)}`,
      lead_id: `lead-${Math.floor(1000 + Math.random() * 9000)}`,
      flagged_for_admin_review: false,
      estimated_wait_minutes: 15,
    };
  }
}
