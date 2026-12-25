import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, requireAuth } from "@/lib/server/auth";
import { redactAadhaarDigits } from "@/lib/server/integrations";

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, ["STUDENT", "TUTOR"]);
  if ("error" in auth) return auth.error;
  const { against_tutor_id, lead_id, description } = (await req.json().catch(() => ({}))) as {
    against_tutor_id?: string;
    lead_id?: string;
    description?: string;
  };
  if (!against_tutor_id || !description) {
    return apiError("VALIDATION_ERROR", "against_tutor_id and description are required.", 400);
  }
  const pool = getMysqlPool();
  if (!pool) return NextResponse.json({ id: uuidv7(), status: "OPEN" }, { status: 201 });

  const id = uuidv7();
  await pool.query(
    `INSERT INTO complaints (id, against_tutor_id, filed_by, lead_id, description, status)
     VALUES (?, ?, ?, ?, ?, 'OPEN')`,
    [id, against_tutor_id, auth.user.sub, lead_id ?? null, redactAadhaarDigits(description)]
  );
  return NextResponse.json({ id, status: "OPEN" }, { status: 201 });
}
