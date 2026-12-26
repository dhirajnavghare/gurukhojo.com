import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { cacheInvalidatePrefix } from "@/lib/server/cache";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  hasStaffModulePermission,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  resolveAgencyScope,
  writeAuditLog,
} from "@/lib/server/auth";
import { requireFeatureEnabled } from "@/lib/server/config-service";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(req: NextRequest) {
  const scope = await resolveAgencyScope(req);
  if ("error" in scope) return scope.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ tutors: [], tutor_used: 0, tutor_limit: 20 });
  }

  const [ag] = await pool.query<RowDataPacket[]>(
    "SELECT tutor_limit FROM agency_profiles WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [scope.agencyId]
  );
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT tp.id, u.full_name, u.account_status, tp.stream, tp.teaching_mode,
            tp.availability_status, tp.direct_access, tp.is_verified, tp.response_rate, tp.acceptance_rate
     FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     WHERE tp.agency_id = ? AND tp.deleted_at IS NULL
     LIMIT 200`,
    [scope.agencyId]
  );
  return NextResponse.json({
    tutors: rows,
    tutor_used: rows.length,
    tutor_limit: Number(ag[0]?.tutor_limit ?? 20),
  });
}

/** POST /api/v1/agency/tutors — Agency Admin creates affiliated tutor capped by tutor_limit. */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;

  const regBlock = await requireFeatureEnabled("tutor_registration");
  if (regBlock && !isDemoModeAllowed()) return regBlock;

  const { full_name, mobile, email, direct_access = false } = (await req.json().catch(() => ({}))) as {
    full_name?: string;
    mobile?: string;
    email?: string;
    direct_access?: boolean;
  };
  const cleanName = typeof full_name === "string" ? full_name.trim() : "";
  const rawMobile = typeof mobile === "string" ? mobile.trim() : "";
  const rawEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const cleanMobile = rawMobile.replace(/\D/g, "");
  const hasMobile = Boolean(rawMobile);
  const hasEmail = Boolean(rawEmail);
  if (!cleanName || cleanName.length > 120 || (!hasMobile && !hasEmail)) {
    return apiError(
      "VALIDATION_ERROR",
      "full_name (1-120 chars) and a valid 10-digit mobile number or email address are required.",
      400
    );
  }
  if (hasMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
    return apiError("VALIDATION_ERROR", "mobile must be a valid 10-digit Indian number.", 400);
  }
  if (hasEmail && !EMAIL_RE.test(rawEmail)) {
    return apiError("VALIDATION_ERROR", "email must be a valid email address.", 400);
  }
  if (direct_access !== undefined && typeof direct_access !== "boolean") {
    return apiError("VALIDATION_ERROR", "direct_access must be a boolean.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ tutor_id: uuidv7(), account_status: "PENDING", source: "demo" }, { status: 201 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [agRows] = await conn.query<RowDataPacket[]>(
      `SELECT ap.id, ap.city_id, ap.tutor_limit, u.account_status
       FROM agency_profiles ap
       JOIN users u ON u.id = ap.user_id
       WHERE ap.user_id = ? AND ap.deleted_at IS NULL
       LIMIT 1 FOR UPDATE`,
      [auth.user.sub]
    );
    if (agRows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Agency profile not found.", 404);
    }
    if (String(agRows[0].account_status) !== "ACTIVE") {
      await conn.rollback();
      return apiError("FORBIDDEN", "Agency onboarding must be completed before adding tutors.", 403);
    }
    const agencyId = String(agRows[0].id);
    const cityId = agRows[0].city_id ? String(agRows[0].city_id) : null;
    const tutorLimit = Number(agRows[0].tutor_limit ?? 20);

    const [[cnt]] = await conn.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM tutor_profiles WHERE agency_id = ? AND deleted_at IS NULL",
      [agencyId]
    );
    if (Number(cnt?.cnt ?? 0) >= tutorLimit) {
      await conn.rollback();
      return apiError(
        "AGENCY_TUTOR_LIMIT_REACHED",
        `Agency has reached its affiliated tutor limit (${tutorLimit}).`,
        409
      );
    }

    const userId = uuidv7();
    const tutorId = uuidv7();
    await conn.query(
      `INSERT INTO users (id, mobile, mobile_verified, email_verified, role, account_status, full_name, email)
       VALUES (?, ?, 0, 0, 'TUTOR', 'PENDING', ?, ?)`,
      [userId, hasMobile ? cleanMobile : null, cleanName, hasEmail ? rawEmail : null]
    );
    await conn.query(
      `INSERT INTO tutor_profiles (id, user_id, city_id, agency_id, direct_access)
       VALUES (?, ?, ?, ?, ?)`,
      [tutorId, userId, cityId, agencyId, direct_access ? 1 : 0]
    );
    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "AGENCY_TUTOR_CREATED",
      entityType: "tutor_profiles",
      entityId: tutorId,
      newValue: { agency_id: agencyId, city_id: cityId, direct_access: Boolean(direct_access) },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json(
      { user_id: userId, tutor_id: tutorId, agency_id: agencyId, account_status: "PENDING" },
      { status: 201 }
    );
  } catch (err) {
    await conn.rollback();
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", "A tutor with this mobile or email already exists.", 409);
    }
    console.error("[AGENCY:TUTOR_CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to create tutor account.", 500);
  } finally {
    conn.release();
  }
}

export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const scope = await resolveAgencyScope(req);
  if ("error" in scope) return scope.error;
  const { tutor_id, availability_status, direct_access } = (await req.json().catch(() => ({}))) as {
    tutor_id?: string;
    availability_status?: "AVAILABLE" | "BUSY";
    direct_access?: boolean;
  };
  if (typeof tutor_id !== "string" || !tutor_id.trim()) {
    return apiError("VALIDATION_ERROR", "tutor_id required.", 400);
  }
  if (
    availability_status !== undefined &&
    availability_status !== "AVAILABLE" &&
    availability_status !== "BUSY"
  ) {
    return apiError("VALIDATION_ERROR", "availability_status must be AVAILABLE or BUSY.", 400);
  }
  if (direct_access !== undefined && typeof direct_access !== "boolean") {
    return apiError("VALIDATION_ERROR", "direct_access must be a boolean.", 400);
  }
  // Only AGENCY_ADMIN may mutate direct_access (lead-routing bypass); staff need TUTOR_LEADS for availability.
  if (direct_access !== undefined && !scope.isAgencyAdmin) {
    return apiError("FORBIDDEN", "Only the Agency Admin can change direct_access routing.", 403);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Updated (demo)" });
  }
  if (!scope.isAgencyAdmin && !(await hasStaffModulePermission(pool, scope.user.sub, "TUTOR_LEADS"))) {
    return apiError("FORBIDDEN", "Missing required module permission: TUTOR_LEADS.", 403);
  }

  const [upd] = await pool.query<ResultSetHeader>(
    `UPDATE tutor_profiles
     SET availability_status = COALESCE(?, availability_status),
         direct_access = COALESCE(?, direct_access),
         busy_since = CASE
           WHEN ? = 'BUSY' THEN NOW(3)
           WHEN ? = 'AVAILABLE' THEN NULL
           ELSE busy_since
         END
     WHERE id = ? AND agency_id = ? AND deleted_at IS NULL`,
    [
      availability_status ?? null,
      direct_access === undefined ? null : direct_access ? 1 : 0,
      availability_status ?? null,
      availability_status ?? null,
      tutor_id.trim(),
      scope.agencyId,
    ]
  );
  if (upd.affectedRows === 0) {
    return apiError("NOT_FOUND", "Tutor not found in your agency.", 404);
  }
  if (availability_status !== undefined) {
    cacheInvalidatePrefix("search:tutors:");
  }
  return NextResponse.json({ message: "Agency tutor updated." });
}
