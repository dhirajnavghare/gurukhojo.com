import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, getAuthUser, isDemoModeAllowed, isSameOriginRequest, safeEqual, sha256Hex } from "@/lib/server/auth";
import { matchLead } from "@/lib/server/lead-engine";

/**
 * POST /api/v1/leads
 * Validates DPDP consent, blacklist, hourly rate limit (3/hr),
 * 24h duplicate-lead protection, persists transactionally, and triggers matchLead().
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin submission rejected.", 403);
  }
  const body = await req.json().catch(() => ({}));
  const {
    subject_id,
    level_id,
    area_id,
    teaching_mode = "BOTH",
    preferred_timing,
    budget_min,
    budget_max,
    contact_name,
    contact_mobile,
    consent_accepted,
  } = body ?? {};

  if (!consent_accepted) {
    return apiError(
      "CONSENT_REQUIRED",
      "DPDP Act 2023 consent is required before submitting a requirement.",
      400
    );
  }
  const cleanMobile = String(contact_mobile || "").replace(/\D/g, "");
  if (!subject_id || !level_id || !area_id || !contact_name || !/^[6-9]\d{9}$/.test(cleanMobile)) {
    return apiError(
      "VALIDATION_ERROR",
      "subject_id, level_id, area_id, contact_name, and valid 10-digit contact_mobile are required.",
      400
    );
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    return NextResponse.json({
      requirement_id: `req_${uuidv7()}`,
      lead_id: `lead_${uuidv7().slice(0, 8)}`,
      flagged_for_admin_review: false,
      estimated_wait_minutes: 15,
      source: "demo",
    });
  }

  // Blueprint §6.3 & §11.1: Live lead submission requires a verified OTP session JWT
  const authUser = await getAuthUser(req);
  if (!authUser && !isDemoModeAllowed()) {
    return apiError(
      "UNAUTHORIZED",
      "Verify your mobile number via OTP before submitting a requirement.",
      401
    );
  }
  if (
    authUser &&
    authUser.role !== "MAIN_ADMIN" &&
    !safeEqual(sha256Hex(cleanMobile), authUser.mobile_hash)
  ) {
    return apiError(
      "FORBIDDEN",
      "Contact mobile must match the OTP-verified session mobile number.",
      403
    );
  }

  const conn = await pool.getConnection();
  let leadId = "";
  let requirementId = "";
  try {
    // 1. Blacklist enforcement
    const [bl] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM student_blacklist WHERE mobile = ? LIMIT 1",
      [cleanMobile]
    );
    if (bl.length > 0) {
      return apiError("STUDENT_BLACKLISTED", "This mobile number is blacklisted.", 403);
    }

    // 2. Hourly rate limit: 3 submissions per mobile/hour (§2.4)
    const [rate] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM student_requirements
       WHERE contact_mobile = ? AND created_at >= DATE_SUB(NOW(3), INTERVAL 1 HOUR)`,
      [cleanMobile]
    );
    if (Number(rate[0]?.cnt ?? 0) >= 3) {
      return apiError("LEAD_RATE_LIMIT_EXCEEDED", "Max 3 lead submissions per mobile per hour.", 429);
    }

    // 3. Duplicate lead protection (same mobile + subject + area within 24h, §11.2)
    const [dup] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM student_requirements
       WHERE contact_mobile = ? AND subject_id = ? AND area_id = ?
         AND created_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)
       LIMIT 1`,
      [cleanMobile, subject_id, area_id]
    );
    if (dup.length > 0) {
      return apiError(
        "LEAD_DUPLICATE_SUBMISSION",
        "Same mobile, subject, and area submitted within the last 24 hours.",
        409
      );
    }

    await conn.beginTransaction();
    requirementId = uuidv7();
    leadId = uuidv7();

    await conn.query(
      `INSERT INTO student_requirements (
         id, user_id, subject_id, level_id, area_id, preferred_mode, preferred_timing,
         budget_min, budget_max, contact_name, contact_mobile
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        requirementId,
        authUser?.sub ?? null,
        subject_id,
        level_id,
        area_id,
        teaching_mode,
        preferred_timing ?? null,
        budget_min ?? null,
        budget_max ?? null,
        contact_name,
        cleanMobile,
      ]
    );
    await conn.query(
      "INSERT INTO leads (id, requirement_id, status, processing_state) VALUES (?, ?, 'UNASSIGNED', 'PENDING')",
      [leadId, requirementId]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    console.error("[LEADS:CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to submit requirement right now.", 500);
  } finally {
    conn.release();
  }

  // Trigger 3-stage matching engine (best-effort async handoff)
  const matchResult = await matchLead(leadId).catch(() => ({ assigned: false }));

  return NextResponse.json(
    {
      requirement_id: requirementId,
      lead_id: leadId,
      matched: matchResult.assigned,
      flagged_for_admin_review: !matchResult.assigned,
      estimated_wait_minutes: matchResult.assigned ? 15 : 60,
      source: "mysql",
    },
    { status: 201 }
  );
}
