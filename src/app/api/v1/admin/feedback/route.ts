import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireStaffPermission,
} from "@/lib/server/auth";

const VALID_STATUSES = new Set(["OPEN", "REVIEWED", "RESOLVED"]);

export async function GET(req: NextRequest) {
  const auth = await requireStaffPermission(req, "FEEDBACK_MGMT");
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ items: [] });
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM feedback_items ORDER BY created_at DESC LIMIT 100"
  );
  return NextResponse.json({ items: rows });
}

export async function PATCH(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireStaffPermission(req, "FEEDBACK_MGMT");
  if ("error" in auth) return auth.error;
  const { id, status, admin_reply } = (await req.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    admin_reply?: string;
  };
  if (!id || !status || !VALID_STATUSES.has(status)) {
    return apiError("VALIDATION_ERROR", "Valid id and status (OPEN/REVIEWED/RESOLVED) required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: id || uuidv7(), status });
  }
  await pool.query(
    "UPDATE feedback_items SET status = ?, admin_reply = ? WHERE id = ?",
    [status, admin_reply ?? null, id]
  );
  return NextResponse.json({ id, status });
}
