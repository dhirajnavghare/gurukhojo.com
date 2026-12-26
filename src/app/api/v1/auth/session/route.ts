import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({
      user_id: auth.user.sub,
      role: auth.user.role,
      session_id: auth.user.jti,
      source: "demo",
    });
  }

  const [users] = await pool.query<RowDataPacket[]>(
    "SELECT id, role, account_status, full_name, email, mobile_verified, email_verified, (password_hash IS NOT NULL) AS password_configured FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [auth.user.sub]
  );
  if (users.length === 0) {
    return NextResponse.json({ error_code: "NOT_FOUND", message: "User not found" }, { status: 404 });
  }
  const [tp] = await pool.query<RowDataPacket[]>(
    "SELECT id, profile_completeness, is_verified, availability_status FROM tutor_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [auth.user.sub]
  );
  const [sp] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM student_profiles WHERE user_id = ? LIMIT 1",
    [auth.user.sub]
  );
  const [ap] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM agency_profiles WHERE user_id = ? AND deleted_at IS NULL LIMIT 1",
    [auth.user.sub]
  );
  const [perms] = await pool.query<RowDataPacket[]>(
    "SELECT module_key FROM staff_permissions WHERE user_id = ?",
    [auth.user.sub]
  );

  return NextResponse.json({
    user_id: users[0].id,
    role: users[0].role,
    account_status: users[0].account_status,
    full_name: users[0].full_name,
    email: users[0].email ?? null,
    mobile_verified: Boolean(users[0].mobile_verified),
    email_verified: Boolean(users[0].email_verified),
    password_configured: Boolean(users[0].password_configured),
    entity_ids: {
      tutor_id: tp[0]?.id ?? null,
      student_id: sp[0]?.id ?? null,
      agency_id: ap[0]?.id ?? null,
    },
    tutor_profile: tp[0]
      ? {
          profile_completeness: Number(tp[0].profile_completeness),
          is_verified: Boolean(tp[0].is_verified),
          availability_status: tp[0].availability_status,
        }
      : null,
    staff_permissions: perms.map((p) => p.module_key),
    session_id: auth.user.jti,
  });
}
