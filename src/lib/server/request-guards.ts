import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/lib/server/auth";

export const DEFAULT_MAX_JSON_BYTES = 64 * 1024; // 64 KiB
export const DEFAULT_MAX_UPLOAD_BYTES = 11 * 1024 * 1024; // 11 MiB (10 MiB file + multipart overhead)

/**
 * Safely read and parse a JSON request body with strict byte-length enforcement
 * (prevents memory exhaustion DoS even when Content-Length is spoofed or omitted).
 */
export async function readBoundedJson<T = Record<string, unknown>>(
  req: NextRequest,
  maxBytes = DEFAULT_MAX_JSON_BYTES
): Promise<{ data: T } | { error: NextResponse }> {
  const clHeader = req.headers.get("content-length");
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      return {
        error: apiError(
          "PAYLOAD_TOO_LARGE",
          `Request body exceeds ${Math.round(maxBytes / 1024)} KB limit.`,
          413
        ),
      };
    }
  }

  if (!req.body) {
    return { data: {} as T };
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          return {
            error: apiError(
              "PAYLOAD_TOO_LARGE",
              `Request body exceeds ${Math.round(maxBytes / 1024)} KB limit.`,
              413
            ),
          };
        }
        chunks.push(value);
      }
    }
  } catch {
    return { error: apiError("VALIDATION_ERROR", "Unable to read request body.", 400) };
  }

  if (total === 0) return { data: {} as T };
  const text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
  try {
    const parsed = JSON.parse(text) as T;
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { error: apiError("VALIDATION_ERROR", "JSON body must be an object.", 400) };
    }
    return { data: parsed };
  } catch {
    return { error: apiError("VALIDATION_ERROR", "Malformed JSON request body.", 400) };
  }
}

/** Reject oversized multipart/form-data uploads before buffering via req.formData(). */
export function checkUploadContentLength(
  req: NextRequest,
  maxBytes = DEFAULT_MAX_UPLOAD_BYTES
): NextResponse | null {
  const clHeader = req.headers.get("content-length");
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      return apiError(
        "PAYLOAD_TOO_LARGE",
        `Upload request exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit.`,
        413
      );
    }
  }
  return null;
}
