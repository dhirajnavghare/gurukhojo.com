import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { redactAadhaarDigits } from "@/lib/server/integrations";
import { notifyMainAdmins, notifyUserWithRetry } from "@/lib/server/governance";

const VALID_CATEGORIES = new Set([
  "NO_RESPONSE",
  "MISCONDUCT",
  "MISREPRESENTATION",
  "PRICING",
  "NO_SHOW",
  "OTHER",
]);

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["STUDENT", "TUTOR"]);
  if ("error" in auth) return auth.error;
  const { against_tutor_id, lead_id, category = "OTHER", description } = (await req.json().catch(() => ({}))) as {
    against_tutor_id?: string;
    lead_id?: string;
    category?: string;
    description?: string;
  };
  if (!against_tutor_id || !description || !description.trim() || description.length > 2000) {
    return apiError("VALIDATION_ERROR", "against_tutor_id and description (max 2000 chars) are required.", 400);
  }
  const cleanCategory = VALID_CATEGORIES.has(category) ? category : "OTHER";
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), status: "OPEN", category: cleanCategory }, { status: 201 });
  }

  // Application-layer self-complaint guard (also backed by trg_prevent_self_complaint)
  const [tutor] = await pool.query<RowDataPacket[]>(
    `SELECT tp.user_id, u.mobile, u.email
     FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id
     WHERE tp.id = ? LIMIT 1`,
    [against_tutor_id]
  );
  if (tutor.length === 0) {
    return apiError("TUTOR_NOT_FOUND", "Target tutor not found.", 404);
  }
  if (tutor[0].user_id === auth.user.sub) {
    return apiError("VALIDATION_ERROR", "Cannot file a complaint against yourself.", 400);
  }

  // §14.1: Students can only complain about a lead after it is Accepted or Closed
  if (lead_id && auth.user.role === "STUDENT") {
    const [leadRows] = await pool.query<RowDataPacket[]>(
      `SELECT l.status, sr.user_id
       FROM leads l
       JOIN student_requirements sr ON sr.id = l.requirement_id
       WHERE l.id = ? AND l.deleted_at IS NULL LIMIT 1`,
      [lead_id]
    );
    if (leadRows.length === 0 || leadRows[0].user_id !== auth.user.sub) {
      return apiError("FORBIDDEN", "Lead not found for your student account.", 403);
    }
    const allowedStatuses = new Set(["ACCEPTED", "DEMO_SCHEDULED", "CONVERTED", "CLOSED"]);
    if (!allowedStatuses.has(String(leadRows[0].status))) {
      return apiError(
        "VALIDATION_ERROR",
        "Complaints can only be submitted after a lead is Accepted or Closed.",
        400
      );
    }
  }

  const id = uuidv7();
  await pool.query(
    `INSERT INTO complaints (id, against_tutor_id, filed_by, lead_id, category, description, status)
     VALUES (?, ?, ?, ?, ?, ?, 'OPEN')`,
    [id, against_tutor_id, auth.user.sub, lead_id ?? null, cleanCategory, redactAadhaarDigits(description.trim())]
  );
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "COMPLAINT_FILED",
    entityType: "complaints",
    entityId: id,
    newValue: { against_tutor_id, lead_id: lead_id ?? null, category: cleanCategory },
    ipAddress: getClientIp(req),
  });
  await notifyMainAdmins(
    pool,
    "New Complaint Filed",
    `Category: ${cleanCategory} against tutor ${against_tutor_id}.`,
    { complaint_id: id }
  );
  // §15.3: Notify tutor without exposing complainant PII so they can submit a response
  await notifyUserWithRetry(pool, {
    userId: String(tutor[0].user_id),
    mobile: tutor[0].mobile,
    email: tutor[0].email,
    type: "ALERT",
    title: "Complaint Received for Review",
    body: `A complaint (${cleanCategory}) has been filed and routed to Main Admin review. You may submit your response from the Tutor Dashboard.`,
    payload: { complaint_id: id },
  });
  return NextResponse.json({ id, status: "OPEN", category: cleanCategory }, { status: 201 });
}
