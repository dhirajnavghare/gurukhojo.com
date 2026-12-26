import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";

/** POST /api/v1/tutors — Main Admin creates a new tutor account (§18.5.3). */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { mobile, full_name, email, city_id, agency_id, direct_access } = (await req
    .json()
    .catch(() => ({}))) as {
    mobile?: string;
    full_name?: string;
    email?: string;
    city_id?: string | null;
    agency_id?: string | null;
    direct_access?: boolean;
  };
  const cleanName = typeof full_name === "string" ? full_name.trim() : "";
  const cleanMobile = typeof mobile === "string" ? mobile.replace(/\D/g, "") : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!cleanName || cleanName.length > 120 || (!cleanMobile && !cleanEmail)) {
    return apiError("VALIDATION_ERROR", "full_name (1-120 chars) and at least one of email or 10-digit mobile are required.", 400);
  }
  if (cleanMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
    return apiError("VALIDATION_ERROR", "mobile must be a valid 10-digit Indian number.", 400);
  }
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return apiError("VALIDATION_ERROR", "email must be a valid email address.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ user_id: uuidv7(), tutor_id: uuidv7(), source: "demo" }, { status: 201 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const dupConds: string[] = [];
    const dupParams: string[] = [];
    if (cleanMobile) {
      dupConds.push("mobile = ?");
      dupParams.push(cleanMobile);
    }
    if (cleanEmail) {
      dupConds.push("email = ?");
      dupParams.push(cleanEmail);
    }
    const [dup] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM users WHERE (${dupConds.join(" OR ")}) AND deleted_at IS NULL LIMIT 1`,
      dupParams
    );
    if (dup.length > 0) {
      await conn.rollback();
      return apiError("CONFLICT", "An active account with this email or mobile already exists.", 409);
    }
    if (city_id) {
      const [cityRows] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM cities WHERE id = ? LIMIT 1",
        [city_id]
      );
      if (cityRows.length === 0) {
        await conn.rollback();
        return apiError("VALIDATION_ERROR", "Selected city_id does not exist.", 400);
      }
    }
    if (agency_id) {
      const [agencyRows] = await conn.query<RowDataPacket[]>(
        "SELECT id, tutor_limit FROM agency_profiles WHERE id = ? AND deleted_at IS NULL LIMIT 1 FOR UPDATE",
        [agency_id]
      );
      if (agencyRows.length === 0) {
        await conn.rollback();
        return apiError("VALIDATION_ERROR", "Selected agency_id does not exist.", 400);
      }
      const [[agCnt]] = await conn.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM tutor_profiles WHERE agency_id = ? AND deleted_at IS NULL",
        [agency_id]
      );
      if (Number(agCnt?.cnt ?? 0) >= Number(agencyRows[0].tutor_limit ?? 20)) {
        await conn.rollback();
        return apiError("AGENCY_TUTOR_LIMIT_REACHED", "Selected agency has reached its tutor limit.", 409);
      }
    }

    const userId = uuidv7();
    const tutorId = uuidv7();
    await conn.query(
      `INSERT INTO users (id, mobile, mobile_verified, email, email_verified, role, account_status, full_name)
       VALUES (?, ?, 0, ?, 0, 'TUTOR', 'PENDING', ?)`,
      [userId, cleanMobile || null, cleanEmail || null, cleanName]
    );
    await conn.query(
      `INSERT INTO tutor_profiles (id, user_id, city_id, agency_id, direct_access)
       VALUES (?, ?, ?, ?, ?)`,
      [tutorId, userId, city_id ?? null, agency_id ?? null, direct_access ? 1 : 0]
    );
    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "TUTOR_CREATED_BY_ADMIN",
      entityType: "tutor_profiles",
      entityId: tutorId,
      newValue: { user_id: userId, agency_id: agency_id ?? null },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json({ user_id: userId, tutor_id: tutorId, account_status: "PENDING" }, { status: 201 });
  } catch (err) {
    await conn.rollback();
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", "An account with this email or mobile already exists.", 409);
    }
    console.error("[ADMIN:CREATE_TUTOR_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to create tutor account.", 500);
  } finally {
    conn.release();
  }
}
