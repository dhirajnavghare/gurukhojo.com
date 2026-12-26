import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
  getClientIp,
  isDemoModeAllowed,
  isSameOriginRequest,
  requireAuth,
  writeAuditLog,
} from "@/lib/server/auth";
import { cacheInvalidatePrefix } from "@/lib/server/cache";

/**
 * POST /api/v1/admin/subjects — Manage 4-tier subject hierarchy:
 * category -> board -> level -> subject (§7.1, §18.5.3).
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["MAIN_ADMIN"]);
  if ("error" in auth) return auth.error;

  const { tier, name, parent_id, sort_order = 0 } = (await req.json().catch(() => ({}))) as {
    tier?: "category" | "board" | "level" | "subject";
    name?: string;
    parent_id?: string;
    sort_order?: number;
  };
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!tier || !cleanName || cleanName.length > 120) {
    return apiError("VALIDATION_ERROR", "tier and name (1-120 chars) are required.", 400);
  }
  if (tier !== "category" && !parent_id) {
    return apiError("VALIDATION_ERROR", `parent_id is required for tier ${tier}.`, 400);
  }
  if (tier !== "category" && tier !== "board" && tier !== "level" && tier !== "subject") {
    return apiError("VALIDATION_ERROR", "tier must be category, board, level, or subject.", 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), tier, name: cleanName }, { status: 201 });
  }

  const id = uuidv7();
  try {
    if (tier === "category") {
      await pool.query("INSERT INTO subject_categories (id, name) VALUES (?, ?)", [id, cleanName]);
    } else if (tier === "board") {
      await pool.query("INSERT INTO boards (id, category_id, name) VALUES (?, ?, ?)", [id, parent_id, cleanName]);
    } else if (tier === "level") {
      await pool.query("INSERT INTO levels (id, board_id, name, sort_order) VALUES (?, ?, ?, ?)", [
        id,
        parent_id,
        cleanName,
        Number(sort_order) || 0,
      ]);
    } else {
      await pool.query("INSERT INTO subjects (id, level_id, name) VALUES (?, ?, ?)", [id, parent_id, cleanName]);
    }
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "ER_NO_REFERENCED_ROW_2") {
      return apiError("VALIDATION_ERROR", `Invalid parent_id for tier ${tier}.`, 400);
    }
    if (code === "ER_DUP_ENTRY") {
      return apiError("CONFLICT", `A ${tier} named "${cleanName}" already exists under this parent.`, 409);
    }
    console.error("[ADMIN:SUBJECT_CREATE_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to create subject hierarchy item.", 500);
  }

  cacheInvalidatePrefix("search:");
  await writeAuditLog({
    actorId: auth.user.sub,
    action: `SUBJECT_HIERARCHY_${tier.toUpperCase()}_CREATED`,
    entityType: tier,
    entityId: id,
    newValue: { name: cleanName, parent_id: parent_id ?? null },
    ipAddress: getClientIp(req),
  });
  return NextResponse.json({ id, tier, name: cleanName }, { status: 201 });
}
