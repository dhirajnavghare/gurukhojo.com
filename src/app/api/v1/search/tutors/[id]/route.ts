import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { MOCK_TUTORS } from "@/lib/mock-data";
import { computeCompositeScore } from "@/lib/types";
import {
  apiError,
  getAuthUser,
  getClientIp,
  isMockFallbackAllowed,
} from "@/lib/server/auth";
import { getRuntimeConfig } from "@/lib/server/config-service";
import { checkRateLimit } from "@/lib/server/rate-limit";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ip = getClientIp(req) || "unknown";
  const rl = checkRateLimit(`search_detail_ip:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Too many requests. Retry in ${rl.retryAfterSecs}s.`, 429);
  }
  const runtime = await getRuntimeConfig();
  const guestBrowsing = runtime.capabilities.features.guest_browsing.effective;
  if (!guestBrowsing) {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return apiError("FEATURE_DISABLED", "Anonymous guest browsing is currently disabled. Please sign in.", 403);
    }
  }
  const cacheControlHeader = guestBrowsing
    ? "public, s-maxage=60, stale-while-revalidate=120"
    : "private, no-store";
  const { id } = await context.params;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isMockFallbackAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    const tutor = MOCK_TUTORS.find((t) => t.id === id);
    if (!tutor) return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);
    return NextResponse.json(tutor);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT tp.id, u.full_name, tp.bio, tp.years_experience, tp.stream,
            tp.teaching_mode, tp.class_type, tp.availability_status,
            tp.response_rate, tp.acceptance_rate, tp.profile_completeness,
            tp.is_verified,
            IF(tp.penalty_expires_at IS NOT NULL AND tp.penalty_expires_at > NOW(3), 1, 0) AS response_penalty_active
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     WHERE tp.id = ? AND tp.is_verified = 1 AND u.account_status = 'ACTIVE'
       AND tp.deleted_at IS NULL AND u.deleted_at IS NULL
     LIMIT 1`,
    [id]
  );
  if (rows.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor not found.", 404);
  const r = rows[0];

  const [areas] = await pool.query<RowDataPacket[]>(
    `SELECT a.name FROM tutor_service_areas tsa
     JOIN areas a ON a.id = tsa.area_id
     WHERE tsa.tutor_id = ? AND a.is_active = 1 ORDER BY a.name`,
    [id]
  );
  const [subjects] = await pool.query<RowDataPacket[]>(
    `SELECT s.id AS subject_id, s.name AS subject_name, l.id AS level_id, l.name AS level_name
     FROM tutor_subjects ts
     JOIN subjects s ON s.id = ts.subject_id
     JOIN levels l ON l.id = ts.level_id
     WHERE ts.tutor_id = ? AND s.deleted_at IS NULL AND l.deleted_at IS NULL ORDER BY s.name`,
    [id]
  );

  const resp = Number(r.response_rate);
  const acc = Number(r.acceptance_rate);
  const comp = Number(r.profile_completeness);

  return NextResponse.json(
    {
      id: r.id,
      full_name: r.full_name,
      bio: r.bio ?? "",
      years_experience: Number(r.years_experience ?? 0),
      stream: r.stream ?? "General",
      teaching_mode: r.teaching_mode,
      class_type: r.class_type,
      availability_status: r.availability_status,
      response_rate: resp,
      acceptance_rate: acc,
      profile_completeness: comp,
      composite_score: computeCompositeScore(resp, acc, comp, null, Boolean(r.response_penalty_active)),
      distance_km: null,
      service_areas: areas.map((a) => a.name),
      subjects,
      is_verified: true,
      response_penalty_active: Boolean(r.response_penalty_active),
    },
    {
      headers: {
        "Cache-Control": cacheControlHeader,
      },
    }
  );
}
