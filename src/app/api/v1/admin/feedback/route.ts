import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN", "STAFF"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) return NextResponse.json({ items: [] });
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM feedback_items ORDER BY created_at DESC LIMIT 100"
  );
  return NextResponse.json({ items: rows });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN", "STAFF"]);
  if ("error" in auth) return auth.error;
  const { id, status, admin_reply } = (await req.json().catch(() => ({}))) as {
    id?: string;
    status?: "OPEN" | "REVIEWED" | "RESOLVED";
    admin_reply?: string;
  };
  if (!id || !status) return apiError("VALIDATION_ERROR", "id and status required.", 400);
  const pool = getMysqlPool();
  if (pool) {
    await pool.query(
      "UPDATE feedback_items SET status = ?, admin_reply = ? WHERE id = ?",
      [status, admin_reply ?? null, id]
    );
  }
  return NextResponse.json({ id: id || uuidv7(), status });
}
