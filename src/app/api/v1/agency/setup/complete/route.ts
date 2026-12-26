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
  const cleanAgencyName = typeof agency_name === "string" ? agency_name.trim() : "";
  const cleanContactPerson = typeof contact_person === "string" && contact_person.trim() ? contact_person.trim().slice(0, 120) : null;
  const cleanCityId = typeof city_id === "string" && city_id.trim() ? city_id.trim() : null;
  const cleanToken = typeof setup_token === "string" ? setup_token : "";
  const cleanGstin = typeof gst_number === "string" ? gst_number.trim().toUpperCase() : "";
  if (!cleanAgencyName || cleanAgencyName.length > 200) {
    return apiError("VALIDATION_ERROR", "agency_name (1-200 chars) is required.", 400);
  }
  if (cleanGstin && !isValidGstin(cleanGstin)) {
    return apiError("VALIDATION_ERROR", "Invalid 15-character GSTIN format (§20.3).", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Agency setup complete (demo)", status: "ACTIVE" });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    // Blueprint §13.8 Step 2: lock & validate 48-hour setup link token atomically
    const [agRows] = await conn.query<RowDataPacket[]>(
      `SELECT ap.id, ap.setup_token_hash, ap.setup_expires_at, u.account_status,
              IF(ap.setup_expires_at IS NULL OR ap.setup_expires_at <= NOW(3), 1, 0) AS is_expired
       FROM agency_profiles ap
       JOIN users u ON u.id = ap.user_id
       WHERE ap.user_id = ? AND ap.deleted_at IS NULL LIMIT 1 FOR UPDATE`,
      [auth.user.sub]
    );
    if (agRows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Agency profile not found.", 404);
    }
    if (agRows[0].account_status !== "PENDING") {
      await conn.rollback();
      return apiError(
        "CONFLICT",
        "Only PENDING agencies can complete initial onboarding.",
        409
      );
    }
    if (cleanCityId) {
      const [cityRows] = await conn.query<RowDataPacket[]>(
        "SELECT id FROM cities WHERE id = ? AND is_active = 1 LIMIT 1",
        [cleanCityId]
      );
      if (cityRows.length === 0) {
        await conn.rollback();
        return apiError("VALIDATION_ERROR", "Selected city does not exist or is inactive.", 400);
      }
    }
    if (!agRows[0].setup_token_hash) {
      await conn.rollback();
      return apiError(
        "AGENCY_SETUP_LINK_EXPIRED",
        "No active onboarding link is present. Ask Main Admin to issue a new 48-hour setup link.",
        410
      );
    }
    const expired = Number(agRows[0].is_expired) === 1;
    if (expired || !cleanToken || !safeEqual(sha256Hex(cleanToken), String(agRows[0].setup_token_hash))) {
      await conn.rollback();
      return apiError(
        "AGENCY_SETUP_LINK_EXPIRED",
        "48-hour setup link is invalid or expired. Ask Main Admin to regenerate it.",
        410
      );
    }

    await conn.query(
      `UPDATE agency_profiles
       SET agency_name = ?, contact_person = COALESCE(?, contact_person),
           address = COALESCE(?, address),
           city_id = COALESCE(?, city_id), gst_number = ?, last_active_at = NOW(3),
           setup_token_hash = NULL, setup_expires_at = NULL
       WHERE user_id = ? AND deleted_at IS NULL`,
      [
        cleanAgencyName,
        cleanContactPerson,
        typeof address === "string" && address.trim() ? address.trim().slice(0, 500) : null,
        cleanCityId,
        cleanGstin || null,
        auth.user.sub,
      ]
    );
    const [usrUpd] = await conn.query<import("mysql2/promise").ResultSetHeader>(
      "UPDATE users SET account_status = 'ACTIVE' WHERE id = ? AND account_status = 'PENDING'",
      [auth.user.sub]
    );
    if (usrUpd.affectedRows !== 1) {
      await conn.rollback();
      return apiError("CONFLICT", "Account status changed during onboarding. Please refresh.", 409);
    }
    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "AGENCY_SETUP_COMPLETED",
      entityType: "agency_profiles",
      entityId: String(agRows[0].id),
      newValue: { agency_name: cleanAgencyName, city_id: cleanCityId, status: "ACTIVE" },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id: agRows[0].id, status: "ACTIVE", message: "Agency setup complete." });
  } catch (err) {
    await conn.rollback();
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", "An agency with this name already exists.", 409);
    }
    console.error("[AGENCY:SETUP_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to complete agency setup.", 500);
  } finally {
    conn.release();
  }
}
