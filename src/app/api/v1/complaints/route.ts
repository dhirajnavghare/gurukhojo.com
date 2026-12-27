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
import { checkRateLimit } from "@/lib/server/rate-limit";
import { readBoundedJson } from "@/lib/server/request-guards";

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
  const rl = checkRateLimit(`complaint:${auth.user.sub}`, 5, 60 * 60 * 1000);
  if (!rl.allowed) {
    return apiError("RATE_LIMIT_EXCEEDED", `Too many complaints submitted. Retry in ${rl.retryAfterSecs}s.`, 429);
  }
  const parsed = await readBoundedJson<{
    against_tutor_id?: string;
    lead_id?: string;
    category?: string;
    description?: string;
  }>(req);
  if ("error" in parsed) return parsed.error;
  const { against_tutor_id, lead_id, category = "OTHER", description } = parsed.data;
  const cleanTutorId = typeof against_tutor_id === "string" ? against_tutor_id.trim() : "";
  const cleanLeadId = typeof lead_id === "string" && lead_id.trim() ? lead_id.trim() : null;
  const cleanDesc = typeof description === "string" ? description.trim() : "";
  if (!cleanTutorId || !cleanDesc || cleanDesc.length > 2000) {
    return apiError("VALIDATION_ERROR", "against_tutor_id and description (1-2000 chars) are required.", 400);
  }
  if ((auth.user.role === "STUDENT" || auth.user.role === "TUTOR") && !cleanLeadId) {
    return apiError("VALIDATION_ERROR", "lead_id is required to file a complaint.", 400);
  }
  const cleanCategory = typeof category === "string" && VALID_CATEGORIES.has(category) ? category : "OTHER";
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), status: "OPEN", category: cleanCategory }, { status: 201 });
  }

  // Application-layer self-complaint guard (also backed by trg_prevent_self_complaint)
  const [tutor] = await pool.query<RowDataPacket[]>(
    `SELECT tp.user_id, u.mobile, u.email
     FROM tutor_profiles tp JOIN users u ON u.id = tp.user_id
     WHERE tp.id = ? AND tp.deleted_at IS NULL LIMIT 1`,
    [cleanTutorId]
  );
  if (tutor.length === 0) {
    return apiError("TUTOR_NOT_FOUND", "Target tutor not found.", 404);
  }
  if (tutor[0].user_id === auth.user.sub) {
    return apiError("VALIDATION_ERROR", "Cannot file a complaint against yourself.", 400);
  }

  // §14.1: Verify lead ownership AND relationship to the target tutor
  if (cleanLeadId && auth.user.role === "STUDENT") {
    const [leadRows] = await pool.query<RowDataPacket[]>(
      `SELECT l.status, l.accepted_by_tutor_id, sr.user_id
       FROM leads l
       JOIN student_requirements sr ON sr.id = l.requirement_id
       WHERE l.id = ? AND l.deleted_at IS NULL LIMIT 1`,
      [cleanLeadId]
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
    if (String(leadRows[0].accepted_by_tutor_id || "") !== cleanTutorId) {
      return apiError("VALIDATION_ERROR", "against_tutor_id does not match the tutor assigned to this lead.", 400);
    }
  } else if (cleanLeadId && auth.user.role === "TUTOR") {
    const [asgnRows] = await pool.query<RowDataPacket[]>(
      `SELECT l.accepted_by_tutor_id,
              EXISTS(
                SELECT 1 FROM lead_assignments la2
                WHERE la2.lead_id = l.id AND la2.tutor_id = ?
              ) AS target_assigned_to_lead
       FROM leads l
       JOIN lead_assignments la ON la.lead_id = l.id
       JOIN tutor_profiles tp ON tp.id = la.tutor_id
       WHERE l.id = ? AND tp.user_id = ? AND l.deleted_at IS NULL LIMIT 1`,
      [cleanTutorId, cleanLeadId, auth.user.sub]
    );
    if (asgnRows.length === 0) {
      return apiError("FORBIDDEN", "Referenced lead was not assigned to your account.", 403);
    }
    const targetRelated =
      String(asgnRows[0].accepted_by_tutor_id || "") === cleanTutorId ||
      Number(asgnRows[0].target_assigned_to_lead) === 1;
    if (!targetRelated) {
      return apiError(
        "VALIDATION_ERROR",
        "against_tutor_id must be associated with the referenced lead.",
        400
      );
    }
  }

  if (cleanLeadId) {
    const [dup] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM complaints
       WHERE filed_by = ? AND lead_id = ? AND against_tutor_id = ? AND deleted_at IS NULL
       LIMIT 1`,
      [auth.user.sub, cleanLeadId, cleanTutorId]
    );
    if (dup.length > 0) {
      return apiError("CONFLICT", "You have already filed a complaint for this lead and tutor.", 409);
    }
  }

  const id = uuidv7();
  await pool.query(
    `INSERT INTO complaints (id, against_tutor_id, filed_by, lead_id, category, description, status)
     VALUES (?, ?, ?, ?, ?, ?, 'OPEN')`,
    [id, cleanTutorId, auth.user.sub, cleanLeadId, cleanCategory, redactAadhaarDigits(cleanDesc)]
  );
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "COMPLAINT_FILED",
    entityType: "complaints",
    entityId: id,
    newValue: { against_tutor_id: cleanTutorId, lead_id: cleanLeadId, category: cleanCategory },
    ipAddress: getClientIp(req),
  });
  await notifyMainAdmins(
    pool,
    "New Complaint Filed",
    `Category: ${cleanCategory} against tutor ${cleanTutorId}.`,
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
