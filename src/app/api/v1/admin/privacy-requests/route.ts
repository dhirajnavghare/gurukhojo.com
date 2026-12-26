import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool } from "@/lib/db";
import { apiError, isDemoModeAllowed, requireAuth } from "@/lib/server/auth";
import { buildCursorEnvelope, parsePagination } from "@/lib/server/pagination";

/** GET /api/v1/admin/privacy-requests — List DPDP Act 2023 access/erasure/grievance requests (§19.2). */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { limit, cursor } = parsePagination(req.nextUrl.searchParams);
  const status = req.nextUrl.searchParams.get("status");

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ data: [], next_cursor: null, total_count: 0 });
  }

  const where = ["1=1"];
  const params: Array<string | number> = [];
  const countWhere = ["1=1"];
  const countParams: string[] = [];
  if (status) {
    where.push("status = ?");
    params.push(status);
    countWhere.push("status = ?");
    countParams.push(status);
  }
  if (cursor) {
    where.push("id < ?");
    params.push(cursor);
  }

  const [rows] = await pool.query<Array<RowDataPacket & { id: string }>>(
    `SELECT id, user_id, request_type, details, status, created_at
     FROM privacy_requests
     WHERE ${where.join(" AND ")}
     ORDER BY id DESC LIMIT ?`,
    [...params, limit + 1]
  );
  const [[cnt]] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS cnt FROM privacy_requests WHERE ${countWhere.join(" AND ")}`,
    countParams
  );
  return NextResponse.json(buildCursorEnvelope(rows, limit, Number(cnt?.cnt ?? 0)));
}
