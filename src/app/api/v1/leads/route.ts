import { after, NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getAuthUser,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  safeEqual,
  writeAuditLog,
} from "@/lib/server/auth";
import { getRuntimeConfig, requireFeatureEnabled } from "@/lib/server/config-service";
import { checkLeadFraud, recordAbuseFlag } from "@/lib/server/fraud";
import { notifyMainAdmins } from "@/lib/server/governance";
import { matchLead } from "@/lib/server/lead-engine";
import { haversineKm } from "@/lib/server/matching-utils";
import { readBoundedJson } from "@/lib/server/request-guards";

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
  const pool = getMysqlPool();
  // §17.5: Validate JWT FIRST — missing or expired JWT returns HTTP 401 before any other logic runs.
  const authUser = await getAuthUser(req);
  if (!authUser && (pool || !isDemoModeAllowed())) {
    return apiError(
      "UNAUTHORIZED",
      "Verify your contact details before submitting a requirement.",
      401
    );
  }
  const featureBlock = await requireFeatureEnabled("lead_generation");
  if (featureBlock && !isDemoModeAllowed()) return featureBlock;

  const parsed = await readBoundedJson<Record<string, unknown>>(req);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;
  const {
    subject_id,
    level_id,
    area_id,
    teaching_mode = "BOTH",
    preferred_timing,
    class_frequency,
    budget_min,
    budget_max,
    contact_name,
    contact_mobile,
    contact_email,
    consent_accepted,
    declared_age,
  } = body ?? {};

  if (!consent_accepted) {
    return apiError(
      "CONSENT_REQUIRED",
      "DPDP Act 2023 consent is required before submitting a requirement.",
      400
    );
  }
  const cleanMobile = typeof contact_mobile === "string" ? contact_mobile.replace(/\D/g, "") : "";
  const cleanEmail = typeof contact_email === "string" ? contact_email.trim().toLowerCase() : "";
  const cleanName = typeof contact_name === "string" ? contact_name.trim() : "";
  const cleanTiming =
    typeof preferred_timing === "string" && preferred_timing.trim()
      ? preferred_timing.trim().slice(0, 100)
      : null;
  const validModes = new Set(["ONLINE", "OFFLINE", "BOTH"]);
  const hasValidMobile = /^[6-9]\d{9}$/.test(cleanMobile);
  const hasValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
  if (
    typeof subject_id !== "string" || !subject_id.trim() ||
    typeof level_id !== "string" || !level_id.trim() ||
    typeof area_id !== "string" || !area_id.trim() ||
    !cleanName ||
    cleanName.length > 120 ||
    (!hasValidMobile && !hasValidEmail)
  ) {
    return apiError(
      "VALIDATION_ERROR",
      "subject_id, level_id, area_id, contact_name (1-120 chars), and a valid mobile number or email address are required.",
      400
    );
  }
  if (preferred_timing !== undefined && preferred_timing !== null && (typeof preferred_timing !== "string" || preferred_timing.length > 100)) {
    return apiError("VALIDATION_ERROR", "preferred_timing must be a string up to 100 characters.", 400);
  }
  if (!validModes.has(String(teaching_mode))) {
    return apiError("VALIDATION_ERROR", "teaching_mode must be ONLINE, OFFLINE, or BOTH.", 400);
  }
  const hasBudgetMin = budget_min !== undefined && budget_min !== null && String(budget_min).trim() !== "";
  const hasBudgetMax = budget_max !== undefined && budget_max !== null && String(budget_max).trim() !== "";
  const parsedBudgetMin = hasBudgetMin ? Number(budget_min) : null;
  const parsedBudgetMax = hasBudgetMax ? Number(budget_max) : null;
  if (
    (parsedBudgetMin !== null && (!Number.isFinite(parsedBudgetMin) || parsedBudgetMin < 0 || parsedBudgetMin > 1_000_000)) ||
    (parsedBudgetMax !== null && (!Number.isFinite(parsedBudgetMax) || parsedBudgetMax < 0 || parsedBudgetMax > 1_000_000)) ||
    (parsedBudgetMin !== null && parsedBudgetMax !== null && parsedBudgetMin > parsedBudgetMax)
  ) {
    return apiError(
      "VALIDATION_ERROR",
      "Budget values must be non-negative numbers with budget_min <= budget_max.",
      400
    );
  }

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

  // Bind submitted contact identifiers strictly to the authenticated user's verified mobile/email
  // so an email-verified user cannot spoof a third-party victim's mobile number (and vice versa).
  let verifiedMobile: string | null = hasValidMobile ? cleanMobile : null;
  let verifiedEmail: string | null = hasValidEmail ? cleanEmail : null;
  if (authUser && authUser.role !== "MAIN_ADMIN") {
    const [uRows] = await pool.query<RowDataPacket[]>(
      "SELECT mobile, mobile_verified, email, email_verified FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
      [authUser.sub]
    );
    if (uRows.length === 0) {
      return apiError("UNAUTHORIZED", "Authenticated account not found.", 401);
    }
    const u = uRows[0];
    const allowedMobile = Number(u.mobile_verified) === 1 && u.mobile ? String(u.mobile) : null;
    const allowedEmail = Number(u.email_verified) === 1 && u.email ? String(u.email).toLowerCase() : null;
    const matchesMobile = Boolean(verifiedMobile && allowedMobile && safeEqual(verifiedMobile, allowedMobile));
    const matchesEmail = Boolean(verifiedEmail && allowedEmail && safeEqual(verifiedEmail, allowedEmail));
    if (verifiedMobile && !matchesMobile) {
      return apiError("FORBIDDEN", "contact_mobile must match your verified mobile number.", 403);
    }
    if (verifiedEmail && !matchesEmail) {
      return apiError("FORBIDDEN", "contact_email must match your verified email address.", 403);
    }
    if (!matchesMobile && !matchesEmail) {
      return apiError("FORBIDDEN", "Contact details must match your verified session.", 403);
    }
    verifiedMobile = matchesMobile ? verifiedMobile : null;
    verifiedEmail = matchesEmail ? verifiedEmail : null;
  }

  const runtime = await getRuntimeConfig();
  const hourlyLimit = runtime.config.business.lead_submit_hourly_limit;

  const conn = await pool.getConnection();
  let leadId = "";
  let requirementId = "";
  let isDuplicate = false;
  let fraudFlagged = false;
  try {
    // Serialize hourly-limit and duplicate checks inside a transaction lock on the caller's user row (when present).
    await conn.beginTransaction();
    if (authUser?.sub) {
      await conn.query("SELECT id FROM users WHERE id = ? FOR UPDATE", [authUser.sub]);
    }

    // 1. Blacklist enforcement (check submitted mobile AND account mobile even when email-only lead)
    const mobilesToCheck = new Set<string>();
    if (verifiedMobile) mobilesToCheck.add(verifiedMobile);
    if (authUser?.sub && authUser.role !== "MAIN_ADMIN") {
      const [um] = await conn.query<RowDataPacket[]>(
        "SELECT mobile FROM users WHERE id = ? AND mobile IS NOT NULL LIMIT 1",
        [authUser.sub]
      );
      if (um[0]?.mobile) mobilesToCheck.add(String(um[0].mobile));
    }
    if (mobilesToCheck.size > 0) {
      const [bl] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM student_blacklist
         WHERE mobile IN (?) AND (is_permanent = 1 OR expires_at IS NULL OR expires_at > NOW(3))
         LIMIT 1`,
        [Array.from(mobilesToCheck)]
      );
      if (bl.length > 0) {
        await conn.rollback();
        return apiError("STUDENT_BLACKLISTED", "This mobile number is blacklisted.", 403);
      }
    }

    // 1b. Enforce abuse_flags block across mobile and email identifiers
    const abuseVals = [verifiedMobile, verifiedEmail, ...Array.from(mobilesToCheck)].filter(
      (v): v is string => Boolean(v)
    );
    if (abuseVals.length > 0) {
      const [ab] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM abuse_flags
         WHERE entity_type = 'mobile' AND entity_value IN (?)
           AND is_blocked = 1 AND blocked_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)
         LIMIT 1`,
        [abuseVals]
      );
      if (ab.length > 0) {
        await conn.rollback();
        return apiError("ABUSE_BLOCKED", "Lead submission is temporarily blocked pending review.", 403);
      }
    }

    // 1c. Enforce minor guardian consent check — fail closed if declared_age < 18 OR omitted/invalid on non-admin account
    const parsedAge =
      declared_age !== undefined && declared_age !== null && String(declared_age).trim() !== ""
        ? Number(declared_age)
        : null;
    const isMinorOrUnknown =
      runtime.capabilities.requireGuardianForMinors &&
      (parsedAge === null || !Number.isFinite(parsedAge) || parsedAge < 18);
    let parentalConsentVerified = false;
    if (authUser && authUser.role !== "MAIN_ADMIN" && isMinorOrUnknown) {
      const [pConsent] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM consent_logs
         WHERE user_id = ? AND parental_consent = 1
         ORDER BY created_at DESC LIMIT 1`,
        [authUser.sub]
      );
      if (pConsent.length === 0) {
        await conn.rollback();
        return apiError(
          "PARENTAL_CONSENT_REQUIRED",
          "Declare age (18+) or complete verified parent/guardian consent before submitting a requirement.",
          403
        );
      }
      parentalConsentVerified = true;
    }

    // 2. Configurable hourly rate limit across user_id, contact_mobile, AND contact_email
    const conds: string[] = [];
    const params: unknown[] = [];
    if (authUser?.sub && authUser.role !== "MAIN_ADMIN") {
      conds.push("user_id = ?");
      params.push(authUser.sub);
    }
    if (verifiedMobile) {
      conds.push("contact_mobile = ?");
      params.push(verifiedMobile);
    }
    if (verifiedEmail) {
      conds.push("contact_email = ?");
      params.push(verifiedEmail);
    }
    const [rate] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS cnt FROM student_requirements
       WHERE (${conds.join(" OR ")}) AND created_at >= DATE_SUB(NOW(3), INTERVAL 1 HOUR)`,
      params
    );
    if (Number(rate[0]?.cnt ?? 0) >= hourlyLimit) {
      await conn.rollback();
      await recordAbuseFlag({
        entityType: "mobile",
        entityValue: (verifiedMobile || verifiedEmail)!,
        reason: "LEAD_HOURLY_RATE_LIMIT",
      });
      return apiError("LEAD_RATE_LIMIT_EXCEEDED", `Max ${hourlyLimit} lead submissions per hour.`, 429);
    }

    // Resolve area snapshot coordinates (never exposed to public)
    const [areaRows] = await conn.query<RowDataPacket[]>(
      "SELECT pincode, latitude, longitude FROM areas WHERE id = ? AND is_active = 1 LIMIT 1",
      [area_id]
    );
    if (areaRows.length === 0) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "Selected area does not exist or is inactive.", 400);
    }
    const [subjRows] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM subjects WHERE id = ? AND level_id = ? AND deleted_at IS NULL LIMIT 1",
      [subject_id, level_id]
    );
    if (subjRows.length === 0) {
      await conn.rollback();
      return apiError("VALIDATION_ERROR", "Selected subject and level combination does not exist.", 400);
    }
    const reqLat = Number(areaRows[0].latitude);
    const reqLng = Number(areaRows[0].longitude);
    const reqPin = String(areaRows[0].pincode);

    // 3. Duplicate lead detection: same user/mobile/email + subject within 1 km centroid in 24h
    const [prior] = await conn.query<RowDataPacket[]>(
      `SELECT sr.area_id, COALESCE(sr.latitude, a.latitude) AS lat, COALESCE(sr.longitude, a.longitude) AS lng
       FROM student_requirements sr
       JOIN areas a ON a.id = sr.area_id
       WHERE (${conds.map((c) => `sr.${c}`).join(" OR ")}) AND sr.subject_id = ?
         AND sr.created_at >= DATE_SUB(NOW(3), INTERVAL 24 HOUR)`,
      [...params, subject_id]
    );
    for (const p of prior) {
      if (p.area_id === area_id || haversineKm(reqLat, reqLng, Number(p.lat), Number(p.lng)) <= 1.0) {
        isDuplicate = true;
        break;
      }
    }

    // 4. Fraud rule check (mobile or email)
    const fraudRes = verifiedMobile
      ? await checkLeadFraud(conn, verifiedMobile, "SMS")
      : await checkLeadFraud(conn, verifiedEmail!, "EMAIL");
    fraudFlagged = fraudRes.flagged;

    requirementId = uuidv7();
    leadId = uuidv7();

    await conn.query(
      `INSERT INTO student_requirements (
         id, user_id, subject_id, level_id, area_id, pincode, latitude, longitude,
         preferred_mode, preferred_timing, class_frequency, budget_min, budget_max, contact_name, contact_mobile, contact_email, is_duplicate
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        cleanTiming,
        typeof class_frequency === "string" && class_frequency.trim()
          ? class_frequency.trim().slice(0, 100)
          : null,
        parsedBudgetMin,
        parsedBudgetMax,
        cleanName,
        verifiedMobile,
        verifiedEmail,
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
    if (authUser?.sub) {
      await conn.query(
        `INSERT INTO consent_logs (id, user_id, consent_version, purpose, ip_address, parental_consent)
         VALUES (?, ?, 'v30.2', 'LEAD_SUBMIT', ?, ?)`,
        [uuidv7(), authUser.sub, getClientIp(req), parentalConsentVerified ? 1 : 0]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    console.error("[LEADS:CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to submit requirement right now.", 500);
  } finally {
    conn.release();
  }

  await writeAuditLog({
    actorId: authUser?.sub ?? null,
    action: "LEAD_CREATED",
    entityType: "leads",
    entityId: leadId,
    newValue: {
      subject_id,
      level_id,
      area_id,
      is_duplicate: isDuplicate,
      fraud_flagged: fraudFlagged,
    },
    ipAddress: getClientIp(req),
  });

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
