import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  safeEqual,
  sha256Hex,
  writeAuditLog,
} from "@/lib/server/auth";
import { isValidGstin } from "@/lib/server/integrations";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { agency_name, contact_person, address, city_id, gst_number, setup_token } = (await req.json().catch(() => ({}))) as {
    agency_name?: string;
    contact_person?: string;
    address?: string;
    city_id?: string;
    gst_number?: string;
    setup_token?: string;
  };
  const cleanGstin = typeof gst_number === "string" ? gst_number.trim().toUpperCase() : "";
  if (!agency_name?.trim()) {
    return apiError("VALIDATION_ERROR", "agency_name is required.", 400);
  }
  if (cleanGstin && !isValidGstin(cleanGstin)) {
    return apiError("VALIDATION_ERROR", "Invalid 15-character GSTIN format (§20.3).", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Agency setup complete (demo)", status: "ACTIVE" });
  }

  // Blueprint §13.8 Step 2: validate 48-hour setup link token if issued
  const [agRows] = await pool.query<RowDataPacket[]>(
    `SELECT ap.id, ap.setup_token_hash, ap.setup_expires_at, u.account_status,
            IF(ap.setup_expires_at IS NULL OR ap.setup_expires_at <= NOW(3), 1, 0) AS is_expired
     FROM agency_profiles ap
     JOIN users u ON u.id = ap.user_id
     WHERE ap.user_id = ? AND ap.deleted_at IS NULL LIMIT 1`,
    [auth.user.sub]
  );
  if (agRows.length === 0) return apiError("NOT_FOUND", "Agency profile not found.", 404);
  if (agRows[0].account_status === "SUSPENDED" || agRows[0].account_status === "DELETED") {
    return apiError("FORBIDDEN", "Suspended or deleted agency accounts cannot complete onboarding.", 403);
  }
  if (city_id) {
    const [cityRows] = await pool.query<RowDataPacket[]>(
      "SELECT id FROM cities WHERE id = ? AND is_active = 1 LIMIT 1",
      [city_id]
    );
    if (cityRows.length === 0) {
      return apiError("VALIDATION_ERROR", "Selected city does not exist or is inactive.", 400);
    }
  }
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
         address = COALESCE(?, address),
         city_id = COALESCE(?, city_id), gst_number = ?, last_active_at = NOW(3),
         setup_token_hash = NULL, setup_expires_at = NULL
     WHERE user_id = ? AND deleted_at IS NULL`,
    [
      agency_name.trim(),
      contact_person ?? null,
      typeof address === "string" && address.trim() ? address.trim().slice(0, 500) : null,
      city_id ?? null,
      cleanGstin || null,
      auth.user.sub,
    ]
  );
  await pool.query("UPDATE users SET account_status = 'ACTIVE' WHERE id = ?", [auth.user.sub]);
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "AGENCY_SETUP_COMPLETED",
    entityType: "agency_profiles",
    entityId: String(agRows[0].id),
    newValue: { agency_name: agency_name.trim(), city_id: city_id ?? null, status: "ACTIVE" },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ id: agRows[0].id, status: "ACTIVE", message: "Agency setup complete." });
}
