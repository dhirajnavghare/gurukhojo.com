import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  GKE1_MAGIC,
  GKE2_MAGIC,
  decryptEnvelopeGke2,
  encryptEnvelopeGke2,
  getActiveSymmetricCipher,
  loadEncryptionKeyring,
} from "./crypto-agility.ts";

/**
 * Hostinger-compatible private document storage adapter.
 * Stores files OUTSIDE `public/` under PRIVATE_UPLOAD_DIR (defaults to `.private-uploads/`)
 * so documents are never exposed via direct HTTP URLs.
 * Supports agile `GKE2` keyring envelopes (AES-256-GCM / ChaCha20-Poly1305 with AAD + key IDs)
 * and transparently reads legacy `GKE1` and unencrypted blobs.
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

async function assertNoSymlinkEscape(filePath: string): Promise<void> {
  const root = getPrivateRoot();
  try {
    const stat = await fs.lstat(/* turbopackIgnore: true */ filePath);
    if (stat.isSymbolicLink()) {
      throw new Error("Symlink storage objects are forbidden.");
    }
    const realRoot = await fs.realpath(/* turbopackIgnore: true */ root);
    const realFile = await fs.realpath(/* turbopackIgnore: true */ filePath);
    if (!realFile.startsWith(realRoot + path.sep)) {
      throw new Error("Resolved storage path escaped private root.");
    }
  } catch (err) {
    if ((err as { code?: string }).code === "ENOENT") return;
    throw err;
  }
}

const ENC_MAGIC = GKE1_MAGIC;

/**
 * Legacy helper kept for backwards compatibility; prefer `loadEncryptionKeyring()` (`GKE2`).
 */
function getEncryptionKey(): Buffer | null {
  const ring = loadEncryptionKeyring();
  if (!ring) return null;
  return ring.keys.get("v1") ?? ring.keys.get(ring.activeKid) ?? null;
}

export function isDocEncryptionConfigured(): boolean {
  return loadEncryptionKeyring() !== null;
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
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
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
  const ring = loadEncryptionKeyring();
  const activeKey = ring?.keys.get(ring.activeKid) ?? null;
  const payload =
    ring && activeKey
      ? encryptEnvelopeGke2(buffer, activeKey, ring.activeKid, getActiveSymmetricCipher(), key)
      : buffer;
  await fs.mkdir(/* turbopackIgnore: true */ path.dirname(filePath), { recursive: true, mode: 0o700 });
  await assertNoSymlinkEscape(filePath);
  await fs.writeFile(/* turbopackIgnore: true */ filePath, payload, { mode: 0o600 });
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  return { storageKey: key, sha256, bytes: buffer.length, encrypted: activeKey !== null };
}

export async function readPrivateObject(key: string): Promise<Buffer | null> {
  try {
    const filePath = resolveContainedPath(key);
    await assertNoSymlinkEscape(filePath);
    const raw = await fs.readFile(/* turbopackIgnore: true */ filePath);
    if (raw.length >= 34 && raw.subarray(0, 4).equals(GKE2_MAGIC)) {
      const ring = loadEncryptionKeyring();
      if (!ring) {
        console.error("[STORAGE:DECRYPT_ERROR] GKE2 document read attempted without DOC_ENCRYPTION_KEYRING/DOC_ENCRYPTION_KEY.");
        return null;
      }
      return decryptEnvelopeGke2(raw, ring, key);
    }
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
    await assertNoSymlinkEscape(src);
    await fs.mkdir(/* turbopackIgnore: true */ path.dirname(dst), { recursive: true, mode: 0o700 });
    await assertNoSymlinkEscape(dst);
    // Re-encrypt GKE2 envelopes if key AAD binds the storage key path.
    const raw = await fs.readFile(/* turbopackIgnore: true */ src);
    if (raw.length >= 34 && raw.subarray(0, 4).equals(GKE2_MAGIC)) {
      const ring = loadEncryptionKeyring();
      const activeKey = ring?.keys.get(ring.activeKid) ?? null;
      if (!ring || !activeKey) return false;
      const plaintext = decryptEnvelopeGke2(raw, ring, fromKey);
      const rewrapped = encryptEnvelopeGke2(plaintext, activeKey, ring.activeKid, getActiveSymmetricCipher(), toKey);
      await fs.writeFile(/* turbopackIgnore: true */ dst, rewrapped, { mode: 0o600 });
      await fs.unlink(/* turbopackIgnore: true */ src);
      return true;
    }
    await fs.rename(/* turbopackIgnore: true */ src, /* turbopackIgnore: true */ dst);
    return true;
  } catch {
    return false;
  }
}

export async function deletePrivateObject(key: string): Promise<boolean> {
  try {
    const filePath = resolveContainedPath(key);
    await assertNoSymlinkEscape(filePath);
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
