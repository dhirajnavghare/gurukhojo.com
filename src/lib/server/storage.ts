import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Hostinger-compatible private document storage adapter.
 * Stores files OUTSIDE `public/` under PRIVATE_UPLOAD_DIR (defaults to `.private-uploads/`)
 * so documents are never exposed via direct HTTP URLs.
 * When S3_BUCKET_STAGING / S3_BUCKET_PERMANENT are configured externally, keys remain
 * namespaced identically for seamless future migration to AWS S3 ap-south-1.
 */
function getPrivateRoot(): string {
  const configured = process.env.PRIVATE_UPLOAD_DIR;
  if (configured) return path.resolve(/* turbopackIgnore: true */ configured);
  return path.join(/* turbopackIgnore: true */ process.cwd(), ".private-uploads");
}

function resolveContainedPath(key: string): string {
  const root = getPrivateRoot();
  const safeKey = key.replace(/^\/+/, "");
  const resolved = path.resolve(root, safeKey);
  if (!resolved.startsWith(root + path.sep)) {
    throw new Error("Invalid storage object path (path traversal blocked).");
  }
  return resolved;
}

export async function savePrivateObject(key: string, buffer: Buffer): Promise<{
  storageKey: string;
  sha256: string;
  bytes: number;
}> {
  const filePath = resolveContainedPath(key);
  await fs.mkdir(/* turbopackIgnore: true */ path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(/* turbopackIgnore: true */ filePath, buffer, { mode: 0o600 });
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return { storageKey: key, sha256, bytes: buffer.length };
}

export async function readPrivateObject(key: string): Promise<Buffer | null> {
  try {
    const filePath = resolveContainedPath(key);
    return await fs.readFile(/* turbopackIgnore: true */ filePath);
  } catch {
    return null;
  }
}

export async function movePrivateObject(fromKey: string, toKey: string): Promise<boolean> {
  try {
    const src = resolveContainedPath(fromKey);
    const dst = resolveContainedPath(toKey);
    await fs.mkdir(/* turbopackIgnore: true */ path.dirname(dst), { recursive: true, mode: 0o700 });
    await fs.rename(/* turbopackIgnore: true */ src, /* turbopackIgnore: true */ dst);
    return true;
  } catch {
    return false;
  }
}

export async function deletePrivateObject(key: string): Promise<boolean> {
  try {
    const filePath = resolveContainedPath(key);
    await fs.unlink(/* turbopackIgnore: true */ filePath);
    return true;
  } catch {
    return false;
  }
}

export function buildPermanentDocKey(stagingKey: string): string {
  const permanentBucket = process.env.S3_BUCKET_PERMANENT || "gurukhojo-docs-permanent";
  const parts = stagingKey.split("/");
  if (parts.length <= 1) return `${permanentBucket}/${stagingKey}`;
  return `${permanentBucket}/${parts.slice(1).join("/")}`;
}
