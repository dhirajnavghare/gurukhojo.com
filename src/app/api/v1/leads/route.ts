import { after, NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getAuthUser,
  hmacKeyedHash,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  safeEqual,
} from "@/lib/server/auth";
import { checkLeadFraud } from "@/lib/server/fraud";
import { notifyMainAdmins } from "@/lib/server/governance";
import { matchLead } from "@/lib/server/lead-engine";
import { haversineKm } from "@/lib/server/matching-utils";

/**
 * GET /api/v1/leads — Returns the authenticated student's own submitted leads
 * (includes accepted_tutor_id for accurate complaint filing, never other users' leads).
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["STUDENT", "MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ leads: [] });
  }

  const where = auth.user.role === "MAIN_ADMIN" ? "l.deleted_at IS NULL" : "sr.user_id = ? AND l.deleted_at IS NULL";
  const params = auth.user.role === "MAIN_ADMIN" ? [] : [auth.user.sub];

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, l.accepted_by_tutor_id AS accepted_tutor_id, l.created_at,
            sr.preferred_mode, sr.preferred_timing, sr.budget_min, sr.budget_max,
            s.name AS subject_name, lv.name AS level_name, a.name AS area_name, c.name AS city_name,
            tu.full_name AS assigned_tutor_name
     FROM leads l
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN subjects s ON s.id = sr.subject_id
     JOIN levels lv ON lv.id = sr.level_id
     JOIN areas a ON a.id = sr.area_id
     JOIN cities c ON c.id = a.city_id
     LEFT JOIN tutor_profiles tp ON tp.id = l.accepted_by_tutor_id
     LEFT JOIN users tu ON tu.id = tp.user_id
     WHERE ${where}
     ORDER BY l.created_at DESC LIMIT 50`,
    params
  );
  return NextResponse.json({ leads: rows });
}

/**
 * POST /api/v1/leads
 * Validates DPDP consent, blacklist, hourly rate limit (3/hr),
 * 1 km centroid duplicate-lead protection (§11.2), fraud rules (§18.6),
 * persists transactionally, and triggers async matchLead() via Next.js after().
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
    !safeEqual(hmacKeyedHash(cleanMobile), authUser.mobile_hash)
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
  let isDuplicate = false;
  let fraudFlagged = false;
  try {
    // 1. Blacklist enforcement (respects optional temporary expires_at)
    const [bl] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM student_blacklist
       WHERE mobile = ? AND (is_permanent = 1 OR expires_at IS NULL OR expires_at > NOW(3))
       LIMIT 1`,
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

    // Resolve area snapshot coordinates (never exposed to public)
    const [areaRows] = await conn.query<RowDataPacket[]>(
      "SELECT pincode, latitude, longitude FROM areas WHERE id = ? LIMIT 1",
      [area_id]
    );
    if (areaRows.length === 0) {
      return apiError("VALIDATION_ERROR", "Selected area does not exist.", 400);
    }
    const reqLat = Number(areaRows[0].latitude);
    const reqLng = Number(areaRows[0].longitude);
    const reqPin = String(areaRows[0].pincode);

    // 3. Duplicate lead detection: same mobile + subject within 1 km centroid in 24h (§11.2)
    const [prior] = await conn.query<RowDataPacket[]>(
      `SELECT sr.area_id, COALESCE(sr.latitude, a.latitude) AS lat, COALESCE(sr.longitude, a.longitude) AS lng
       FROM student_requirements sr
       JOIN areas a ON a.id = sr.area_id
       WHERE sr.contact_mobile = ? AND sr.subject_id = ?
         AND sr.created_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
      [cleanMobile, subject_id]
    );
    for (const p of prior) {
      if (p.area_id === area_id || haversineKm(reqLat, reqLng, Number(p.lat), Number(p.lng)) <= 1.0) {
        isDuplicate = true;
        break;
      }
    }

    // 4. Fraud rule check: 5+ distinct subjects in 24h (§18.6)
    const fraudRes = await checkLeadFraud(conn, cleanMobile);
    fraudFlagged = fraudRes.flagged;

    await conn.beginTransaction();
    requirementId = uuidv7();
    leadId = uuidv7();

    await conn.query(
      `INSERT INTO student_requirements (
         id, user_id, subject_id, level_id, area_id, pincode, latitude, longitude,
         preferred_mode, preferred_timing, budget_min, budget_max, contact_name, contact_mobile, is_duplicate
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        requirementId,
        authUser?.sub ?? null,
        subject_id,
        level_id,
        area_id,
        reqPin,
        reqLat,
        reqLng,
        teaching_mode,
        preferred_timing ?? null,
        budget_min ?? null,
        budget_max ?? null,
        contact_name,
        cleanMobile,
        isDuplicate ? 1 : 0,
      ]
    );

    const reviewNotes = [
      isDuplicate ? "[DUPLICATE_FLAGGED]" : "",
      fraudFlagged ? "[FRAUD_REVIEW]" : "",
    ]
      .filter(Boolean)
      .join(" ");

    await conn.query(
      "INSERT INTO leads (id, requirement_id, status, processing_state, admin_notes) VALUES (?, ?, 'UNASSIGNED', 'PENDING', ?)",
      [leadId, requirementId, reviewNotes || null]
    );
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    console.error("[LEADS:CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to submit requirement right now.", 500);
  } finally {
    conn.release();
  }

  const flaggedForReview = isDuplicate || fraudFlagged;
  if (flaggedForReview) {
    after(async () => {
      await notifyMainAdmins(
        pool,
        isDuplicate ? "Duplicate Lead Flagged" : "Suspicious Lead Flagged",
        `Lead ${leadId} was held in UNASSIGNED for Main Admin review.`,
        { lead_id: leadId, is_duplicate: isDuplicate, fraud_flagged: fraudFlagged }
      );
    });
  } else {
    // Asynchronous post-response matching (Hostinger-compatible, zero external queue needed, §11.1)
    after(async () => {
      await matchLead(leadId).catch((err) => {
        console.error("[LEADS:ASYNC_MATCH_ERROR]", err instanceof Error ? err.message : err);
      });
    });
  }

  return NextResponse.json(
    {
      requirement_id: requirementId,
      lead_id: leadId,
      is_duplicate: isDuplicate,
      flagged_for_admin_review: flaggedForReview,
      estimated_wait_minutes: flaggedForReview ? 60 : 15,
      source: "mysql",
    },
    { status: 201 }
  );
}
