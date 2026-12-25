import { NextRequest, NextResponse } from "next/server";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import {
  apiError,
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
  if (!tier || !name?.trim()) {
    return apiError("VALIDATION_ERROR", "tier and name are required.", 400);
  }
  if (tier !== "category" && !parent_id) {
    return apiError("VALIDATION_ERROR", `parent_id is required for tier ${tier}.`, 400);
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ id: uuidv7(), tier, name: name.trim() }, { status: 201 });
  }

  const id = uuidv7();
  if (tier === "category") {
    await pool.query("INSERT INTO subject_categories (id, name) VALUES (?, ?)", [id, name.trim()]);
  } else if (tier === "board") {
    await pool.query("INSERT INTO boards (id, category_id, name) VALUES (?, ?, ?)", [id, parent_id, name.trim()]);
  } else if (tier === "level") {
    await pool.query("INSERT INTO levels (id, board_id, name, sort_order) VALUES (?, ?, ?, ?)", [
      id,
      parent_id,
      name.trim(),
      Number(sort_order) || 0,
    ]);
  } else if (tier === "subject") {
    await pool.query("INSERT INTO subjects (id, level_id, name) VALUES (?, ?, ?)", [id, parent_id, name.trim()]);
  } else {
    return apiError("VALIDATION_ERROR", "tier must be category, board, level, or subject.", 400);
  }

  cacheInvalidatePrefix("search:");
  await writeAuditLog({
    actorId: auth.user.sub,
    action: `SUBJECT_HIERARCHY_${tier.toUpperCase()}_CREATED`,
    entityType: tier,
    entityId: id,
    newValue: { name: name.trim(), parent_id: parent_id ?? null },
  });
  return NextResponse.json({ id, tier, name: name.trim() }, { status: 201 });
}
