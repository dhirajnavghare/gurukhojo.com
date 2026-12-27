import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  maskEmail,
  maskMobile,
  requireAuth,
  resolveAgencyScope,
  writeAuditLog,
} from "@/lib/server/auth";

// §16.1: Agency staff cannot be granted DOC_VERIFICATION (tutor ID/edu documents are admin/platform-only).
const AGENCY_MODULES = new Set(["TUTOR_LEADS", "COMPLAINT_MGMT"]);

/** GET /api/v1/agency/staff — List staff scoped strictly to this agency (§13.7). */
export async function GET(req: NextRequest) {
  const scope = await resolveAgencyScope(req);
  if ("error" in scope) return scope.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ staff: [], staff_used: 0, staff_limit: 5 });
  }

  const [ag] = await pool.query<RowDataPacket[]>(
    "SELECT id, staff_limit FROM agency_profiles WHERE id = ? AND deleted_at IS NULL LIMIT 1",
    [scope.agencyId]
  );
  if (ag.length === 0) return apiError("NOT_FOUND", "Agency profile not found.", 404);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT u.id, u.full_name, u.mobile, u.email, u.account_status, u.last_login_at
     FROM users u
     JOIN staff_permissions sp ON sp.user_id = u.id
     WHERE u.role = 'STAFF' AND u.deleted_at IS NULL
       AND sp.module_key = CONCAT('AGENCY:', ?)
     ORDER BY u.created_at DESC`,
    [ag[0].id]
  );
  // Mask raw PII in API list response (Blueprint §16.1)
  return NextResponse.json({
    staff: rows.map((r) => ({
      ...r,
      email: maskEmail(r.email),
      mobile: maskMobile(r.mobile),
    })),
    staff_used: rows.length,
    staff_limit: Number(ag[0].staff_limit),
  });
}

/**
 * POST /api/v1/agency/staff — Create agency staff enforcing agency_profiles.staff_limit (§13.7).
 * Returns 409 AGENCY_STAFF_LIMIT_REACHED when at cap.
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["AGENCY_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { full_name, mobile, email, modules = [] } = (await req.json().catch(() => ({}))) as {
    full_name?: string;
    mobile?: string;
    email?: string;
    modules?: string[];
  };
  const cleanName = typeof full_name === "string" ? full_name.trim() : "";
  const cleanMobile = typeof mobile === "string" ? mobile.replace(/\D/g, "") : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!cleanName || cleanName.length > 120 || (!cleanMobile && !cleanEmail)) {
    return apiError("VALIDATION_ERROR", "full_name (1-120 chars) and at least one of email or 10-digit mobile are required.", 400);
  }
  if (cleanMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
    return apiError("VALIDATION_ERROR", "mobile must be a valid 10-digit Indian number.", 400);
  }
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return apiError("VALIDATION_ERROR", "email must be a valid email address.", 400);
  }
  if (!Array.isArray(modules)) {
    return apiError("VALIDATION_ERROR", "modules must be an array.", 400);
  }
  const filteredModules = Array.from(new Set(modules.filter((m) => typeof m === "string" && AGENCY_MODULES.has(m))));

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), modules: filteredModules }, { status: 201 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [agRows] = await conn.query<RowDataPacket[]>(
      `SELECT ap.id, ap.staff_limit, u.account_status
       FROM agency_profiles ap
       JOIN users u ON u.id = ap.user_id
       WHERE ap.user_id = ? AND ap.deleted_at IS NULL AND u.deleted_at IS NULL
       LIMIT 1 FOR UPDATE`,
      [auth.user.sub]
    );
    if (agRows.length === 0) {
      await conn.rollback();
      return apiError("NOT_FOUND", "Agency profile not found.", 404);
    }
    if (String(agRows[0].account_status) !== "ACTIVE") {
      await conn.rollback();
      return apiError("FORBIDDEN", "Complete agency onboarding setup before adding staff accounts.", 403);
    }
    const agencyId = agRows[0].id;
    const staffLimit = Number(agRows[0].staff_limit);
    const scopeKey = `AGENCY:${agencyId}`;

    const [[cnt]] = await conn.query<RowDataPacket[]>(
      `SELECT COUNT(DISTINCT u.id) AS cnt
       FROM users u
       JOIN staff_permissions sp ON sp.user_id = u.id
       WHERE u.role = 'STAFF' AND u.deleted_at IS NULL AND sp.module_key = ?`,
      [scopeKey]
    );
    if (Number(cnt?.cnt ?? 0) >= staffLimit) {
      await conn.rollback();
      return apiError(
        "AGENCY_STAFF_LIMIT_REACHED",
        `Agency has reached its staff account limit (${staffLimit}).`,
        409
      );
    }

    const staffId = uuidv7();
    await conn.query(
      `INSERT INTO users (id, mobile, mobile_verified, email, email_verified, role, account_status, full_name)
       VALUES (?, ?, 0, ?, 0, 'STAFF', 'ACTIVE', ?)`,
      [staffId, cleanMobile || null, cleanEmail || null, cleanName]
    );
    await conn.query(
      "INSERT INTO staff_permissions (id, user_id, module_key) VALUES (?, ?, ?)",
      [uuidv7(), staffId, scopeKey]
    );
    for (const mod of filteredModules) {
      await conn.query(
        "INSERT INTO staff_permissions (id, user_id, module_key) VALUES (?, ?, ?)",
        [uuidv7(), staffId, mod]
      );
    }
    await conn.commit();

    await writeAuditLog({
      actorId: auth.user.sub,
      action: "AGENCY_STAFF_CREATED",
      entityType: "users",
      entityId: staffId,
      newValue: { agency_id: agencyId, modules: filteredModules },
      ipAddress: getClientIp(req),
    });

    return NextResponse.json(
      { id: staffId, full_name: cleanName, agency_id: agencyId, modules: filteredModules },
      { status: 201 }
    );
  } catch (err) {
    await conn.rollback();
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", "An account with this email or mobile already exists.", 409);
    }
    console.error("[AGENCY:STAFF_CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to create agency staff account.", 500);
  } finally {
    conn.release();
  }
}
