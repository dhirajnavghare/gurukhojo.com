import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";

/**
 * GET /api/v1/privacy/consents
 * Returns ONLY the authenticated user's own consent records. Never exposes mock or other users' rows.
 */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if ("error" in auth) return auth.error;

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) {
      return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    }
    return NextResponse.json({ consents: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, consent_version, purpose, accepted_at, parental_consent
     FROM consent_logs
     WHERE user_id = ?
     ORDER BY accepted_at DESC
     LIMIT 100`,
    [auth.user.sub]
  );
  return NextResponse.json({
    consents: rows.map((r) => ({
      id: r.id,
      consent_version: r.consent_version,
      purpose: r.purpose,
      accepted_at: r.accepted_at,
      parental_consent: Boolean(r.parental_consent),
    })),
  });
}
