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
import { recordAbuseFlag } from "@/lib/server/fraud";
import { notifyMainAdmins } from "@/lib/server/governance";
import { redactAadhaarDigits } from "@/lib/server/integrations";

const ALLOWED_CATEGORIES = new Set([
  "FAKE_CONTACT",
  "SPAM_PRANK",
  "ABUSIVE_COMMUNICATION",
]);

/**
 * POST /api/v1/tutor/leads/[id]/flag — Blueprint §12.3 Student Abuse Protection.
 * Allows an assigned or accepted tutor to flag a student lead as fake, spam/prank,
 * or abusive. Pauses the lead for Main Admin review, records abuse_flags, and
 * auto-blocks repeat abusive mobile numbers.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSameOriginRequest(req)) {
    return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  }
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;

  const { id: leadId } = await context.params;
  const { category, note } = (await req.json().catch(() => ({}))) as {
    category?: string;
    note?: string;
  };
  if (!category || !ALLOWED_CATEGORIES.has(category)) {
    return apiError(
      "VALIDATION_ERROR",
      "category must be FAKE_CONTACT, SPAM_PRANK, or ABUSIVE_COMMUNICATION.",
      400
    );
  }
  const cleanNote =
    typeof note === "string" ? redactAadhaarDigits(note.trim()).slice(0, 500) : "";

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ lead_id: leadId, flagged: true, category });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT l.id, l.status, sr.contact_mobile, sr.contact_email
     FROM leads l
     JOIN student_requirements sr ON sr.id = l.requirement_id
     JOIN lead_assignments la ON la.lead_id = l.id
     JOIN tutor_profiles tp ON tp.id = la.tutor_id
     WHERE l.id = ? AND tp.user_id = ? AND la.status IN ('ASSIGNED','ACCEPTED') AND l.deleted_at IS NULL
     LIMIT 1`,
    [leadId, auth.user.sub]
  );
  if (rows.length === 0) {
    return apiError("FORBIDDEN", "Active lead assignment not found for your account.", 403);
  }

  // Prevent the same tutor from flagging the same lead repeatedly to auto-block a student.
  const [dupFlag] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM lead_events
     WHERE lead_id = ? AND event_type = 'ABUSE_FLAGGED' AND actor_id = ?
     LIMIT 1`,
    [leadId, auth.user.sub]
  );
  if (dupFlag.length > 0) {
    return apiError("CONFLICT", "You have already flagged this lead for Main Admin review.", 409);
  }

  const lead = rows[0];
  // Neutralize control tags in free-text note so tutors cannot spoof [ESCALATED] / [FRAUD_REVIEW] markers.
  const sanitizedNote = cleanNote
    .replace(/\[(?:ESCALATED|DUPLICATE_FLAGGED|FRAUD_REVIEW|AGENCY_ESCALATED|ABUSE_FLAGGED[^\]]*)\]/gi, "()")
    .trim();
  // Only reset processing_state on UNASSIGNED/ASSIGNED leads; never corrupt ACCEPTED/CONVERTED/CLOSED states.
  await pool.query(
    `UPDATE leads
     SET admin_notes = LEFT(CONCAT(COALESCE(admin_notes, ''), '\n[ABUSE_FLAGGED:', ?, ']', IF(? <> '', CONCAT(' ', ?), '')), 4000),
         processing_state = IF(status IN ('UNASSIGNED','ASSIGNED'), 'PENDING', processing_state),
         processing_lock = IF(status IN ('UNASSIGNED','ASSIGNED'), NULL, processing_lock)
     WHERE id = ?`,
    [category, sanitizedNote, sanitizedNote, leadId]
  );
  await pool.query(
    "INSERT INTO lead_events (id, lead_id, event_type, actor_id, payload) VALUES (?, ?, 'ABUSE_FLAGGED', ?, ?)",
    [uuidv7(), leadId, auth.user.sub, JSON.stringify({ category, note: cleanNote || null })]
  );

  // Only count distinct leads/actors toward auto-blocking a student contact.
  const abuseTarget = lead.contact_mobile
    ? String(lead.contact_mobile)
    : lead.contact_email
    ? String(lead.contact_email)
    : "";
  if (abuseTarget) {
    const [[distinctFlags]] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT le.actor_id) AS cnt
       FROM lead_events le
       JOIN leads l ON l.id = le.lead_id
       JOIN student_requirements sr ON sr.id = l.requirement_id
       WHERE le.event_type = 'ABUSE_FLAGGED'
         AND (sr.contact_mobile = ? OR sr.contact_email = ?)`,
      [abuseTarget, abuseTarget]
    );
    const willBlock = Number(distinctFlags?.cnt ?? 0) >= 2;
    await recordAbuseFlag({
      entityType: "mobile",
      entityValue: abuseTarget,
      reason: `Tutor flagged lead (${category})`,
      block: willBlock,
    });
  }

  await writeAuditLog({
    actorId: auth.user.sub,
    action: "LEAD_ABUSE_FLAGGED",
    entityType: "leads",
    entityId: leadId,
    oldValue: { status: lead.status },
    newValue: { category, note: cleanNote || null },
    ipAddress: getClientIp(req),
  });
  await notifyMainAdmins(
    pool,
    `Student Lead Flagged (${category})`,
    `Tutor flagged lead ${leadId} for review${cleanNote ? `: ${cleanNote}` : ""}.`,
    { lead_id: leadId, category }
  );

  return NextResponse.json({ lead_id: leadId, flagged: true, category });
}
