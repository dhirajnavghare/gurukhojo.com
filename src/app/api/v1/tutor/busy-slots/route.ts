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
  const body = (await req.json().catch(() => ({}))) as { slots?: unknown };
  if (!Array.isArray(body.slots) || body.slots.length > 50) {
    return apiError("VALIDATION_ERROR", "slots must be an array of up to 50 items.", 400);
  }
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
  const normalizeHhMmSs = (t: string) => (t.length === 5 ? `${t}:00` : t);
  const slots: Array<{ day_of_week: number | null; slot_start: string; slot_end: string }> = [];
  for (const raw of body.slots) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return apiError("VALIDATION_ERROR", "Each slot must be an object.", 400);
    }
    const item = raw as { day_of_week?: unknown; slot_start?: unknown; slot_end?: unknown };
    let dow: number | null;
    if (item.day_of_week === null || item.day_of_week === undefined) {
      dow = null;
    } else if (typeof item.day_of_week === "number" && Number.isInteger(item.day_of_week) && item.day_of_week >= 0 && item.day_of_week <= 6) {
      dow = item.day_of_week;
    } else {
      return apiError("VALIDATION_ERROR", "day_of_week must be null or integer 0-6.", 400);
    }
    const rawStart = typeof item.slot_start === "string" ? item.slot_start.trim() : "";
    const rawEnd = typeof item.slot_end === "string" ? item.slot_end.trim() : "";
    if (!timeRe.test(rawStart) || !timeRe.test(rawEnd)) {
      return apiError("VALIDATION_ERROR", "slot_start and slot_end must be valid HH:MM times.", 400);
    }
    const start = normalizeHhMmSs(rawStart);
    const end = normalizeHhMmSs(rawEnd);
    if (start >= end) {
      return apiError("VALIDATION_ERROR", "slot_start must be earlier than slot_end.", 400);
    }
    slots.push({ day_of_week: dow, slot_start: start, slot_end: end });
  }

  const pool = getMysqlPool();
  if (!pool) {
    if (!isDemoModeAllowed()) return apiError("SERVICE_UNAVAILABLE", "Database is not configured.", 503);
    return NextResponse.json({ message: "Busy slots saved (demo)", count: slots.length });
  }

  const [tp] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM tutor_profiles WHERE user_id = ? LIMIT 1",
    [auth.user.sub]
  );
  if (tp.length === 0) return apiError("TUTOR_NOT_FOUND", "Tutor profile not found.", 404);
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
    console.error("[TUTOR:BUSY_SLOTS_ERROR]", err instanceof Error ? err.message : err);
    return apiError("INTERNAL_ERROR", "Unable to save busy slots.", 500);
  } finally {
    conn.release();
  }
}
