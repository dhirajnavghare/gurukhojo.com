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
  const cleanMobile = (mobile || "").replace(/\D/g, "");
  if (!/^[6-9]\d{9}$/.test(cleanMobile) || !full_name?.trim()) {
    return apiError("VALIDATION_ERROR", "Valid 10-digit mobile and full_name are required.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ user_id: uuidv7(), tutor_id: uuidv7(), source: "demo" }, { status: 201 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [dup] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM users WHERE mobile = ? AND deleted_at IS NULL LIMIT 1",
      [cleanMobile]
    );
    if (dup.length > 0) {
      await conn.rollback();
      return apiError("CONFLICT", "An active account with this mobile already exists.", 409);
    }

    const userId = uuidv7();
    const tutorId = uuidv7();
    await conn.query(
      `INSERT INTO users (id, mobile, mobile_verified, role, account_status, full_name, email)
       VALUES (?, ?, 0, 'TUTOR', 'PENDING', ?, ?)`,
      [userId, cleanMobile, full_name.trim(), email?.trim() || null]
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
    console.error("[ADMIN:CREATE_TUTOR_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to create tutor account.", 500);
  } finally {
    conn.release();
  }
}
