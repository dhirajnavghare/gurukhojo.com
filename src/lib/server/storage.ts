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

const ENC_MAGIC = Buffer.from("GKE1", "ascii");

/**
 * Optional AES-256-GCM encryption at rest for Hostinger disk storage.
 * Enable by setting DOC_ENCRYPTION_KEY to a 64-character hex string (32 random bytes).
 * Legacy unencrypted blobs remain readable transparently (checked via GKE1 magic header).
 */
function getEncryptionKey(): Buffer | null {
  const raw = process.env.DOC_ENCRYPTION_KEY?.trim() || "";
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) return null;
  return Buffer.from(raw, "hex");
}

export function isDocEncryptionConfigured(): boolean {
  return getEncryptionKey() !== null;
}

export function encryptObjectBuffer(plaintext: Buffer, key: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([ENC_MAGIC, iv, tag, ciphertext]);
}

export function decryptObjectBuffer(payload: Buffer, key: Buffer): Buffer {
  if (payload.length < 32 || !payload.subarray(0, 4).equals(ENC_MAGIC)) {
    return payload;
  }
  const iv = payload.subarray(4, 16);
  const tag = payload.subarray(16, 32);
  const ciphertext = payload.subarray(32);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export async function savePrivateObject(key: string, buffer: Buffer): Promise<{
  storageKey: string;
  sha256: string;
  bytes: number;
  encrypted: boolean;
}> {
  const filePath = resolveContainedPath(key);
  const encKey = getEncryptionKey();
  const payload = encKey ? encryptObjectBuffer(buffer, encKey) : buffer;
  await fs.mkdir(/* turbopackIgnore: true */ path.dirname(filePath), { recursive: true, mode: 0o700 });
  await fs.writeFile(/* turbopackIgnore: true */ filePath, payload, { mode: 0o600 });
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return { storageKey: key, sha256, bytes: buffer.length, encrypted: encKey !== null };
}

export async function readPrivateObject(key: string): Promise<Buffer | null> {
  try {
    const filePath = resolveContainedPath(key);
    const raw = await fs.readFile(/* turbopackIgnore: true */ filePath);
    if (raw.length >= 32 && raw.subarray(0, 4).equals(ENC_MAGIC)) {
      const encKey = getEncryptionKey();
      if (!encKey) {
        console.error("[STORAGE:DECRYPT_ERROR] Encrypted document read attempted without valid DOC_ENCRYPTION_KEY.");
        return null;
      }
      return decryptObjectBuffer(raw, encKey);
    }
    return raw;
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

export async function existsPrivateObject(key: string): Promise<boolean> {
  try {
    const filePath = resolveContainedPath(key);
    await fs.access(/* turbopackIgnore: true */ filePath);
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
