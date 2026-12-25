/** Blueprint §18.5 cursor-based pagination helpers (time-ordered UUID v7 IDs). */

export interface CursorPaginationParams {
  limit: number;
  cursor: string | null;
}

export function parsePagination(searchParams: URLSearchParams): CursorPaginationParams {
  const rawLimit = Number(searchParams.get("limit") || 20);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 20;
  const rawCursor = searchParams.get("cursor")?.trim() || null;
  const cursor = rawCursor && /^[0-9a-fA-F-]{8,64}$/.test(rawCursor) ? rawCursor : null;
  return { limit, cursor };
}

export function buildCursorEnvelope<T extends { id: string }>(
  rows: T[],
  limit: number,
  totalCount?: number
): { data: T[]; next_cursor: string | null; total_count: number } {
  const hasMore = rows.length > limit;
  const data = hasMore ? rows.slice(0, limit) : rows;
  const next_cursor = hasMore ? data[data.length - 1]?.id ?? null : null;
  return {
    data,
    next_cursor,
    total_count: totalCount ?? data.length,
  };
}
