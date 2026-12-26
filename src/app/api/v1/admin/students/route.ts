import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  isAgencyScopedStaff,
  isDemoModeAllowed,
  maskEmail,
  maskMobile,
  requireStaffPermission,
} from "@/lib/server/auth";

/** GET /api/v1/admin/students — Student account directory for Main Admin / STUDENT_LEADS staff. */
export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "STUDENT_LEADS");
  if ("error" in auth) return auth.error;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ students: [] });
  }

  if (auth.user.role === "STAFF" && (await isAgencyScopedStaff(pool, auth.user.sub))) {
    return apiError(
      "FORBIDDEN",
      "Platform-wide student directory is restricted to Main Admin and platform staff.",
      403
    );
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.id, u.full_name, u.email, u.mobile, u.account_status, u.last_login_at, u.created_at,
            a.name AS area_name,
            (SELECT COUNT(*) FROM student_requirements sr WHERE sr.user_id = u.id) AS requirements_count
     FROM users u
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     LEFT JOIN areas a ON a.id = sp.area_id
     WHERE u.role = 'STUDENT' AND u.deleted_at IS NULL
     ORDER BY u.created_at DESC
     LIMIT 100`
  );
  // Mask raw PII in API list response (Blueprint §16.1)
  return NextResponse.json({
    students: rows.map((r) => ({
      ...r,
      email: maskEmail(r.email),
      mobile: maskMobile(r.mobile),
    })),
  });
}
