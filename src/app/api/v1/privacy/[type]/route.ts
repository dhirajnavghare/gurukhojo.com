import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, getAuthUser } from "@/lib/server/auth";
import { redactAadhaarDigits } from "@/lib/server/integrations";

const MAP: Record<string, "ACCESS" | "ERASURE" | "GRIEVANCE"> = {
  "access-requests": "ACCESS",
  "erasure-requests": "ERASURE",
  grievances: "GRIEVANCE",
};

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ type: string }> }
) {
  const { type } = await context.params;
  const reqType = MAP[type];
  if (!reqType) return apiError("NOT_FOUND", "Unknown privacy request type.", 404);

  const user = await getAuthUser(req);
  const { details } = (await req.json().catch(() => ({}))) as { details?: string };
  const id = uuidv7();
  const pool = getMysqlPool();
  if (pool) {
    await pool.query(
      "INSERT INTO privacy_requests (id, user_id, request_type, details, status) VALUES (?, ?, ?, ?, 'OPEN')",
      [id, user?.sub ?? null, reqType, details ? redactAadhaarDigits(details) : null]
    );
  }
  return NextResponse.json({ id, request_type: reqType, status: "OPEN" }, { status: 201 });
}
