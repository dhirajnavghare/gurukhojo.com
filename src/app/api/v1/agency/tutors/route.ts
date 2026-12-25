import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { cacheInvalidatePrefix } from "@/lib/server/cache";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  resolveAgencyScope,
  writeAuditLog,
} from "@/lib/server/auth";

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
     WHERE tp.agency_id = ? AND tp.deleted_at IS NULL`,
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

  const { full_name, mobile, email, direct_access = false } = (await req.json().catch(() => ({}))) as {
    full_name?: string;
    mobile?: string;
    email?: string;
    direct_access?: boolean;
  };
  const cleanMobile = (mobile || "").replace(/\D/g, "");
  const cleanEmail = (email || "").trim().toLowerCase();
  const hasMobile = /^[6-9]\d{9}$/.test(cleanMobile);
  const hasEmail = EMAIL_RE.test(cleanEmail);
  if (!full_name?.trim() || full_name.trim().length > 120 || (!hasMobile && !hasEmail)) {
    return apiError(
      "VALIDATION_ERROR",
      "full_name and a valid 10-digit mobile number or email address are required.",
      400
    );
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
      "SELECT id, city_id, tutor_limit FROM agency_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
      [auth.user.sub]
    );
    if (agRows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Agency profile not found.", 404);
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
      [userId, hasMobile ? cleanMobile : null, full_name.trim(), hasEmail ? cleanEmail : null]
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
    console.error("[AGENCY:TUTOR_CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("CONFLICT", "Could not create tutor (mobile or email may already exist).", 409);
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
  if (!tutor_id) return apiError("VALIDATION_ERROR", "tutor_id required.", 400);
  if (
    availability_status !== undefined &&
    availability_status !== "AVAILABLE" &&
    availability_status !== "BUSY"
  ) {
    return apiError("VALIDATION_ERROR", "availability_status must be AVAILABLE or BUSY.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Updated (demo)" });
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
      tutor_id,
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
