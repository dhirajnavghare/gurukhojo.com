import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth, safeEqual, sha256Hex } from "@/lib/server/auth";
import { isValidGstin } from "@/lib/server/integrations";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { agency_name, contact_person, city_id, gst_number, setup_token } = (await req.json().catch(() => ({}))) as {
    agency_name?: string;
    contact_person?: string;
    city_id?: string;
    gst_number?: string;
    setup_token?: string;
  };
  if (!agency_name || !gst_number || !isValidGstin(gst_number)) {
    return apiError("VALIDATION_ERROR", "Valid agency_name and 15-char GSTIN required (§20.3).", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Agency setup complete (demo)", status: "ACTIVE" });
  }

  // Blueprint §13.8 Step 2: validate 48-hour setup link token if issued
  const [agRows] = await pool.query<RowDataPacket[]>(
    `SELECT id, setup_token_hash, setup_expires_at,
            IF(setup_expires_at IS NULL OR setup_expires_at <= NOW(3), 1, 0) AS is_expired
     FROM agency_profiles
     WHERE user_id = ? AND deleted_at IS NULL LIMIT 1`,
    [auth.user.sub]
  );
  if (agRows.length === 0) return apiError("NOT_FOUND", "Agency profile not found.", 404);
  if (agRows[0].setup_token_hash) {
    const expired = Number(agRows[0].is_expired) === 1;
    if (expired || !setup_token || !safeEqual(sha256Hex(setup_token), String(agRows[0].setup_token_hash))) {
      return apiError(
        "AGENCY_SETUP_LINK_EXPIRED",
        "48-hour setup link is invalid or expired. Ask Main Admin to regenerate it.",
        410
      );
    }
  }

  await pool.query(
    `UPDATE agency_profiles
     SET agency_name = ?, contact_person = COALESCE(?, contact_person),
         city_id = COALESCE(?, city_id), gst_number = ?, last_active_at = NOW(3),
         setup_token_hash = NULL, setup_expires_at = NULL
     WHERE user_id = ?`,
    [agency_name, contact_person ?? null, city_id ?? null, gst_number.toUpperCase(), auth.user.sub]
  );
  await pool.query("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", [auth.user.sub]);
  return NextResponse.json({ id: agRows[0].id, status: "ACTIVE", message: "Agency setup complete." });
}
