import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
} from "@/lib/server/auth";
import { redactAadhaarDigits } from "@/lib/server/integrations";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["STUDENT", "TUTOR"]);
  if ("error" in auth) return auth.error;
  const { against_tutor_id, lead_id, description } = (await req.json().catch(() => ({}))) as {
    against_tutor_id?: string;
    lead_id?: string;
    description?: string;
  };
  if (!against_tutor_id || !description || !description.trim()) {
    return apiError("VALIDATION_ERROR", "against_tutor_id and description are required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), status: "OPEN" }, { status: 201 });
  }

  // Application-layer self-complaint guard (also backed by trg_prevent_self_complaint)
  const [tutor] = await pool.query<RowDataPacket[]>(
    "SELECT user_id FROM tutor_profiles WHERE id = ? LIMIT 1",
    [against_tutor_id]
  );
  if (tutor.length === 0) {
    return apiError("TUTOR_NOT_FOUND", "Target tutor not found.", 404);
  }
  if (tutor[0].user_id === auth.user.sub) {
    return apiError("VALIDATION_ERROR", "Cannot file a complaint against yourself.", 400);
  }

  const id = uuidv7();
  await pool.query(
    `INSERT INTO complaints (id, against_tutor_id, filed_by, lead_id, description, status)
     VALUES (?, ?, ?, ?, ?, 'OPEN')`,
    [id, against_tutor_id, auth.user.sub, lead_id ?? null, redactAadhaarDigits(description.trim())]
  );
  return NextResponse.json({ id, status: "OPEN" }, { status: 201 });
}
