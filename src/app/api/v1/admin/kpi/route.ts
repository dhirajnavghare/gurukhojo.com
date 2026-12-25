import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN", "STAFF"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({
      active_tutors: 232,
      pending_verification: 3,
      manual_redaction_pending: 2,
      stale_leads_72h: 1,
      escalated_leads_4h: 1,
      pipeline: { UNASSIGNED: 8, ASSIGNED: 14, ACCEPTED: 21, DEMO_SCHEDULED: 11, CONVERTED: 19 },
      source: "demo",
    });
  }

  const [pipelineRows] = await pool.query<RowDataPacket[]>(
    "SELECT status, COUNT(*) AS cnt FROM leads WHERE deleted_at IS NULL GROUP BY status"
  );
  const pipeline: Record<string, number> = {};
  for (const r of pipelineRows) pipeline[r.status] = Number(r.cnt);

  const [[activeTutors]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM tutor_profiles tp
     JOIN users u ON u.id = tp.user_id
     WHERE tp.is_verified = 1 AND u.account_status = 'ACTIVE' AND tp.is_inactive = 0 AND tp.deleted_at IS NULL`
  );
  const [[pendingVer]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM users WHERE account_status IN ('PENDING','UNDER_REVIEW') AND role = 'TUTOR'"
  );
  const [[redaction]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM tutor_documents WHERE status = 'MANUAL_REDACTION_REQUIRED'"
  );
  const [[stale]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM leads WHERE status = 'ACCEPTED' AND updated_at < DATE_SUB(NOW(3), INTERVAL 72 HOUR)"
  );
  const [[esc]] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS cnt FROM leads WHERE admin_notes LIKE '%[ESCALATED]%' AND status NOT IN ('CLOSED','CONVERTED')"
  );

  return NextResponse.json({
    active_tutors: Number(activeTutors.cnt),
    pending_verification: Number(pendingVer.cnt),
    manual_redaction_pending: Number(redaction.cnt),
    stale_leads_72h: Number(stale.cnt),
    escalated_leads_4h: Number(esc.cnt),
    pipeline,
    source: "mysql",
  });
}
