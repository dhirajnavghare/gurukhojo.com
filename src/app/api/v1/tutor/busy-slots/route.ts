import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2/promise";
import { getMysqlPool, uuidv7 } from "@/lib/db";
import { apiError, isDemoModeAllowed, isSameOriginRequest, requireAuth } from "@/lib/server/auth";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ slots: [] });
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT tbs.id, tbs.day_of_week, tbs.slot_start, tbs.slot_end
     FROM tutor_busy_slots tbs
     JOIN tutor_profiles tp ON tp.id = tbs.tutor_id
     WHERE tp.user_id = ? ORDER BY tbs.day_of_week, tbs.slot_start`,
    [auth.user.sub]
  );
  return NextResponse.json({ slots: rows });
}

export async function PUT(req: NextRequest) {
  if (!isSameOriginRequest(req)) return apiError("FORBIDDEN", "Cross-origin request rejected.", 403);
  const auth = await requireAuth(req, ["TUTOR"]);
  if ("error" in auth) return auth.error;
  const { slots } = (await req.json().catch(() => ({ slots: [] }))) as {
    slots: Array<{ day_of_week: number | null; slot_start: string; slot_end: string }>;
  };
  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Busy slots saved (demo)", count: slots.length });
  }

  const [tp] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM tutor_profiles WHERE user_id = ? LIMIT 1",
    [auth.user.sub]
  );
  if (tp.length === 0) return NextResponse.json({ error_code: "TUTOR_NOT_FOUND" }, { status: 404 });
  const tutorId = tp[0].id;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query("DELETE FROM tutor_busy_slots WHERE tutor_id = ?", [tutorId]);
    for (const s of slots) {
      await conn.query(
        `INSERT INTO tutor_busy_slots (id, tutor_id, day_of_week, slot_start, slot_end, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [uuidv7(), tutorId, s.day_of_week, s.slot_start, s.slot_end, auth.user.sub]
      );
    }
    await conn.commit();
    return NextResponse.json({ message: "Busy slots updated.", count: slots.length });
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
