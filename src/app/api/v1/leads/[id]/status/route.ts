import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool } from "@/lib/db";
import { apiError, requireAuth } from "@/lib/server/auth";

const ALLOWED = new Set(["DEMO_SCHEDULED", "CONVERTED", "CLOSED"]);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(req, ["TUTOR", "MAIN_ADMIN", "AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;
  const { id } = await context.params;
  const { status, close_reason } = (await req.json().catch(() => ({}))) as {
    status?: string;
    close_reason?: string;
  };
  if (!status || !ALLOWED.has(status)) {
    return apiError("VALIDATION_ERROR", "Allowed status: DEMO_SCHEDULED, CONVERTED, CLOSED", 400);
  }
  const pool = getMysqlPool();
  if (!pool) return NextResponse.json({ id, status });

  await pool.query(
    "UPDATE leads SET status = ?, close_reason = ? WHERE id = ?",
    [status, close_reason ?? null, id]
  );
  return NextResponse.json({ id, status });
}
