import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  maskEmail,
  maskMobile,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";

const VALID_MODULES = new Set([
  "DOC_VERIFICATION",
  "COMPLAINT_MGMT",
  "STUDENT_LEADS",
  "TUTOR_LEADS",
  "FEEDBACK_MGMT",
]);

/** GET /api/v1/admin/staff — List Platform Staff accounts and module permissions (§13.6). */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ staff: [] });
  }

  const [users] = await pool.query<RowDataPacket[]>(
    `SELECT u.id, u.full_name, u.mobile, u.email, u.account_status, u.last_login_at
     FROM users u
     WHERE u.role = 'STAFF' AND u.deleted_at IS NULL
     ORDER BY u.created_at DESC`
  );
  const [perms] = await pool.query<RowDataPacket[]>(
    "SELECT user_id, module_key FROM staff_permissions"
  );
  const map = new Map<string, string[]>();
  for (const p of perms) {
    const arr = map.get(p.user_id) ?? [];
    arr.push(p.module_key);
    map.set(p.user_id, arr);
  }
  // Mask raw PII in API list response (Blueprint §16.1)
  return NextResponse.json({
    staff: users.map((u) => ({
      ...u,
      email: maskEmail(u.email),
      mobile: maskMobile(u.mobile),
      modules: map.get(u.id) ?? [],
    })),
  });
}

/** POST /api/v1/admin/staff — Create Platform Staff with scoped module permissions (§13.6). */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { full_name, mobile, email, modules = [] } = (await req.json().catch(() => ({}))) as {
    full_name?: string;
    mobile?: string;
    email?: string;
    modules?: string[];
  };
  const cleanMobile = (mobile || "").replace(/\D/g, "");
  const cleanEmail = (email || "").trim().toLowerCase();
  const hasMobile = Boolean(cleanMobile);
  const hasEmail = Boolean(cleanEmail);
  if (!full_name?.trim() || (!hasMobile && !hasEmail)) {
    return apiError("VALIDATION_ERROR", "full_name and at least one of email or 10-digit mobile are required.", 400);
  }
  if (hasMobile && !/^[6-9]\d{9}$/.test(cleanMobile)) {
    return apiError("VALIDATION_ERROR", "mobile must be a valid 10-digit Indian number.", 400);
  }
  if (hasEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return apiError("VALIDATION_ERROR", "email must be a valid email address.", 400);
  }
  const filteredModules = Array.from(new Set(modules.filter((m) => VALID_MODULES.has(m))));
  if (filteredModules.length === 0) {
    return apiError("VALIDATION_ERROR", "At least one valid module permission is required.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), modules: filteredModules }, { status: 201 });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const id = uuidv7();
    await conn.query(
      `INSERT INTO users (id, mobile, mobile_verified, email, email_verified, role, account_status, full_name)
       VALUES (?, ?, 0, ?, 0, 'STAFF', 'ACTIVE', ?)`,
      [id, hasMobile ? cleanMobile : null, hasEmail ? cleanEmail : null, full_name.trim()]
    );
    for (const mod of filteredModules) {
      await conn.query(
        "INSERT INTO staff_permissions (id, user_id, module_key) VALUES (?, ?, ?)",
        [uuidv7(), id, mod]
      );
    }
    await conn.commit();
    await writeAuditLog({
      actorId: auth.user.sub,
      action: "PLATFORM_STAFF_CREATED",
      entityType: "users",
      entityId: id,
      newValue: { modules: filteredModules },
      ipAddress: getClientIp(req),
    });
    return NextResponse.json({ id, full_name: full_name.trim(), modules: filteredModules }, { status: 201 });
  } catch (err) {
    await conn.rollback();
    console.error("[ADMIN:STAFF_CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("CONFLICT", "Could not create staff account (email or mobile may already exist).", 409);
  } finally {
    conn.release();
  }
}

/** PUT /api/v1/admin/staff — Update module rights or deactivate Platform Staff. */
export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { user_id, modules, account_status } = (await req.json().catch(() => ({}))) as {
    user_id?: string;
    modules?: string[];
    account_status?: "ACTIVE" | "SUSPENDED";
  };
  if (!user_id) return apiError("VALIDATION_ERROR", "user_id is required.", 400);

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ user_id, updated: true });
  }

  const [targetRows] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM users WHERE id = ? AND role = 'STAFF' AND deleted_at IS NULL LIMIT 1",
    [user_id]
  );
  if (targetRows.length === 0) {
    return apiError("NOT_FOUND", "Staff account not found.", 404);
  }

  if (Array.isArray(modules)) {
    const filtered = Array.from(new Set(modules.filter((m) => VALID_MODULES.has(m))));
    // Preserve AGENCY:<id> tenant scope rows when updating platform module rights.
    await pool.query("DELETE FROM staff_permissions WHERE user_id = ? AND module_key NOT LIKE 'AGENCY:%'", [user_id]);
    for (const mod of filtered) {
      await pool.query("INSERT INTO staff_permissions (id, user_id, module_key) VALUES (?, ?, ?)", [
        uuidv7(),
        user_id,
        mod,
      ]);
    }
  }
  if (account_status === "ACTIVE" || account_status === "SUSPENDED") {
    const [upd] = await pool.query<ResultSetHeader>(
      "UPDATE users SET account_status = ? WHERE id = ? AND role = 'STAFF'",
      [account_status, user_id]
    );
    if (upd.affectedRows === 0) {
      return apiError("NOT_FOUND", "Staff account not found.", 404);
    }
    if (account_status === "SUSPENDED") {
      await pool.query("UPDATE sessions SET revoked_at = NOW(3) WHERE user_id = ? AND revoked_at IS NULL", [user_id]);
    }
  }
  await writeAuditLog({
    actorId: auth.user.sub,
    action: "PLATFORM_STAFF_UPDATED",
    entityType: "users",
    entityId: user_id,
    newValue: { modules, account_status },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ user_id, updated: true });
}
