import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getSiteUrl } from "@/lib/env";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  maskEmail,
  maskMobile,
  requireAuth,
  sha256Hex,
  writeAuditLog,
} from "@/lib/server/auth";
import { requireFeatureEnabled } from "@/lib/server/config-service";
import { isValidGstin } from "@/lib/server/integrations";
import { notifyUserWithRetry } from "@/lib/server/governance";

/** GET /api/v1/admin/agencies — List agencies with counts. */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ agencies: [] });
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ap.id, ap.user_id, ap.agency_name, ap.contact_person, ap.city_id, c.name AS city_name,
            u.email, u.mobile, ap.gst_number, ap.staff_limit, ap.tutor_limit, ap.commission_rate, ap.last_active_at, u.account_status,
            (SELECT COUNT(*) FROM tutor_profiles tp WHERE tp.agency_id = ap.id AND tp.deleted_at IS NULL) AS tutors_count,
            (SELECT COUNT(*) FROM leads l WHERE l.assigned_to_agency_id = ap.id AND l.deleted_at IS NULL AND l.status IN ('UNASSIGNED','ASSIGNED')) AS open_leads
     FROM agency_profiles ap
     JOIN users u ON u.id = ap.user_id
     LEFT JOIN cities c ON c.id = ap.city_id
     WHERE ap.deleted_at IS NULL
     ORDER BY ap.created_at DESC
     LIMIT 200`
  );
  // Mask raw PII in API list response (Blueprint §16.1)
  return NextResponse.json({
    agencies: rows.map((r) => ({
      ...r,
      email: maskEmail(r.email),
      mobile: maskMobile(r.mobile),
    })),
  });
}

/**
 * POST /api/v1/admin/agencies — Main Admin creates agency + 48h setup token (§13.8, §18.5.3).
 * Token hash stored in MySQL `agency_profiles` (no Redis required on Hostinger shared hosting).
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const agencyBlock = await requireFeatureEnabled("agency_registration");
  if (agencyBlock && !isDemoModeAllowed()) return agencyBlock;

  const {
    agency_name,
    contact_person,
    mobile,
    email,
    city_id,
    staff_limit = 5,
    tutor_limit = 20,
    commission_rate,
    gst_number,
  } = (await req.json().catch(() => ({}))) as {
    agency_name?: string;
    contact_person?: string;
    mobile?: string;
    email?: string;
    city_id?: string;
    staff_limit?: number;
    tutor_limit?: number;
    commission_rate?: number;
    gst_number?: string;
  };
  const cleanName = typeof agency_name === "string" ? agency_name.trim() : "";
  const cleanContact = typeof contact_person === "string" ? contact_person.trim() : "";
  const cleanMobile = typeof mobile === "string" ? mobile.replace(/\D/g, "") : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const cleanGstin = typeof gst_number === "string" ? gst_number.trim().toUpperCase() : "";
  const sLim = Math.round(Number(staff_limit));
  const tLim = Math.round(Number(tutor_limit));
  if (
    !cleanName || cleanName.length > 200 ||
    !cleanContact || cleanContact.length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) ||
    typeof city_id !== "string" || !city_id.trim()
  ) {
    return apiError(
      "VALIDATION_ERROR",
      "agency_name (1-200 chars), contact_person (1-120 chars), valid email, and city_id are required.",
      400
    );
  }
  if (!Number.isInteger(sLim) || sLim < 1 || sLim > 500 || !Number.isInteger(tLim) || tLim < 1 || tLim > 2000) {
    return apiError("VALIDATION_ERROR", "staff_limit (1-500) and tutor_limit (1-2000) must be positive integers.", 400);
  }
  if (cleanMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
    return apiError("VALIDATION_ERROR", "mobile must be a valid 10-digit Indian number.", 400);
  }
  if (cleanGstin && !isValidGstin(cleanGstin)) {
    return apiError("VALIDATION_ERROR", "Invalid 15-character GSTIN format (§20.3).", 400);
  }
  if (
    commission_rate !== undefined &&
    commission_rate !== null &&
    (typeof commission_rate !== "number" ||
      !Number.isFinite(commission_rate) ||
      commission_rate < 0 ||
      commission_rate > 100)
  ) {
    return apiError("VALIDATION_ERROR", "commission_rate must be a finite number between 0 and 100.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ agency_id: uuidv7(), status: "PENDING", source: "demo" }, { status: 201 });
  }

  const [cityRows] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM cities WHERE id = ? LIMIT 1",
    [city_id]
  );
  if (cityRows.length === 0) {
    return apiError("VALIDATION_ERROR", "Selected city_id does not exist.", 400);
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const userId = uuidv7();
    const agencyId = uuidv7();
    const rawToken = crypto.randomBytes(24).toString("base64url");
    const tokenHash = sha256Hex(rawToken);

    await conn.query(
      `INSERT INTO users (id, mobile, mobile_verified, role, account_status, full_name, email)
       VALUES (?, ?, 0, 'AGENCY_ADMIN', 'PENDING', ?, ?)`,
      [userId, cleanMobile || null, cleanContact, cleanEmail]
    );
    await conn.query(
      `INSERT INTO agency_profiles
         (id, user_id, agency_name, contact_person, city_id, staff_limit, tutor_limit, commission_rate, gst_number, created_by, setup_token_hash, setup_expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, DATE_ADD(NOW(3), INTERVAL 48 HOUR))`,
      [
        agencyId,
        userId,
        cleanName,
        cleanContact,
        city_id,
        sLim,
        tLim,
        commission_rate ?? null,
        cleanGstin || null,
        auth.user.sub,
        tokenHash,
      ]
    );
    await conn.commit();

    const baseUrl = getSiteUrl();
    const setupUrl = `${baseUrl}/agency/onboarding?token=${encodeURIComponent(rawToken)}`;

    // Dispatch setup link directly via email/SMS without persisting plaintext token in notifications table.
    await notifyUserWithRetry(pool, {
      userId,
      mobile: cleanMobile || undefined,
      email: cleanEmail,
      type: "SYSTEM",
      title: "Complete Your GuruKhojo Agency Setup",
      body: `Your agency "${cleanName}" is created. Sign in and use your 48-hour onboarding link sent by the platform administrator.`,
    });
    {
      const { detectEnvAvailability } = await import("@/lib/server/config-service");
      const avail = detectEnvAvailability();
      if (cleanEmail && avail.emailSmtp) {
        const { sendEmail } = await import("@/lib/server/integrations");
        await sendEmail({
          to: cleanEmail,
          subject: "Complete Your GuruKhojo Agency Setup (48h Link)",
          text: `Your agency "${cleanName}" has been created on GuruKhojo. Complete onboarding within 48 hours:\n${setupUrl}`,
        });
      } else if (cleanMobile && avail.smsMsg91) {
        const { sendSms } = await import("@/lib/server/integrations");
        await sendSms({
          mobile: cleanMobile,
          message: `Your GuruKhojo agency "${cleanName}" is ready. Complete setup within 48h: ${setupUrl}`,
          templateId: process.env.MSG91_TEMPLATE_ID_SYSTEM,
        });
      }
    }

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "AGENCY_CREATED",
      entityType: "agency_profiles",
      entityId: agencyId,
      newValue: { agency_name: cleanName, city_id, staff_limit: sLim, tutor_limit: tLim },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({ agency_id: agencyId, user_id: userId, status: "PENDING" }, { status: 201 });
  } catch (err) {
    await conn.rollback();
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", "Could not create agency (name, mobile, or email already exists).", 409);
    }
    console.error("[ADMIN:AGENCY_CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to create agency account.", 500);
  } finally {
    conn.release();
  }
}

/** PUT /api/v1/admin/agencies — Update agency staff_limit / tutor_limit (Main Admin only). */
export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { agency_id, staff_limit, tutor_limit } = (await req.json().catch(() => ({}))) as {
    agency_id?: string;
    staff_limit?: number;
    tutor_limit?: number;
  };
  if (typeof agency_id !== "string" || !agency_id.trim()) {
    return apiError("VALIDATION_ERROR", "agency_id is required.", 400);
  }
  const sLim = staff_limit === undefined ? null : Math.round(Number(staff_limit));
  const tLim = tutor_limit === undefined ? null : Math.round(Number(tutor_limit));
  if ((sLim !== null && (!Number.isInteger(sLim) || sLim < 1 || sLim > 500)) || (tLim !== null && (!Number.isInteger(tLim) || tLim < 1 || tLim > 2000))) {
    return apiError("VALIDATION_ERROR", "staff_limit (1-500) and tutor_limit (1-2000) must be positive integers.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ agency_id, updated: true });
  }
  const [upd] = await pool.query<ResultSetHeader>(
    `UPDATE agency_profiles
     SET staff_limit = COALESCE(?, staff_limit),
         tutor_limit = COALESCE(?, tutor_limit)
     WHERE id = ? AND deleted_at IS NULL`,
    [sLim, tLim, agency_id]
  );
  if (upd.affectedRows === 0) return apiError("NOT_FOUND", "Agency not found.", 404);
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "AGENCY_LIMITS_UPDATED",
    entityType: "agency_profiles",
    entityId: agency_id,
    newValue: { staff_limit: sLim, tutor_limit: tLim },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ agency_id, staff_limit: sLim, tutor_limit: tLim });
}
