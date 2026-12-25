// Zero-dependency password hashing & policy utilities using Node.js built-in scrypt.
// Chosen over native argon2 bindings so Hostinger shared hosting builds reliably with zero node-gyp toolchain.
import crypto from "node:crypto";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_BYTES = 16;

const COMMON_WEAK_PASSWORDS = new Set([
  "1234567890",
  "123456789012",
  "password123",
  "password1234",
  "qwerty12345",
  "admin12345",
  "gurukhojo123",
  "letmein1234",
  "welcome1234",
]);

// Valid pre-formatted dummy hash used to equalize timing when a user record does not exist.
const DUMMY_SALT = "000102030405060708090a0b0c0d0e0f";
const DUMMY_KEY = "00".repeat(KEY_LEN);
export const DUMMY_PASSWORD_HASH = `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${DUMMY_SALT}$${DUMMY_KEY}`;

export function validatePasswordPolicy(password: unknown): { ok: true; password: string } | { ok: false; error: string } {
  if (typeof password !== "string") {
    return { ok: false, error: "Password must be a string." };
  }
  if (password.length < 10) {
    return { ok: false, error: "Password must be at least 10 characters long." };
  }
  if (password.length > 128) {
    return { ok: false, error: "Password must be 128 characters or fewer." };
  }
  if (!password.trim()) {
    return { ok: false, error: "Password cannot be whitespace only." };
  }
  if (COMMON_WEAK_PASSWORDS.has(password.trim().toLowerCase())) {
    return { ok: false, error: "Choose a less common, stronger password." };
  }
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigitOrSymbol = /[\d\W_]/.test(password);
  if (!hasLetter || !hasDigitOrSymbol) {
    return { ok: false, error: "Password must include letters and at least one number or symbol." };
  }
  return { ok: true, password };
}

function scryptAsync(password: string, saltHex: string, n: number, r: number, p: number, keyLen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      Buffer.from(saltHex, "hex"),
      keyLen,
      { N: n, r, p, maxmem: 64 * 1024 * 1024 },
      (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      }
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const saltHex = crypto.randomBytes(SALT_BYTES).toString("hex");
  const key = await scryptAsync(password, saltHex, SCRYPT_N, SCRYPT_R, SCRYPT_P, KEY_LEN);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string | null | undefined): Promise<boolean> {
  if (typeof password !== "string" || !password || password.length > 128) return false;
  const candidate = storedHash && storedHash.startsWith("scrypt$") ? storedHash : DUMMY_PASSWORD_HASH;
  const parts = candidate.split("$");
  if (parts.length !== 6) return false;
  const [, nStr, rStr, pStr, saltHex, keyHex] = parts;
  const n = Number(nStr);
  const r = Number(rStr);
  const p = Number(pStr);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || n < 1024 || n > 131072) {
    return false;
  }
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(keyHex) || keyHex.length % 2 !== 0) {
    return false;
  }
  try {
    const expected = Buffer.from(keyHex, "hex");
    const derived = await scryptAsync(password, saltHex, n, r, p, expected.length);
    const matches = crypto.timingSafeEqual(derived, expected);
    // Always return false if we ran against DUMMY_PASSWORD_HASH.
    return Boolean(storedHash && storedHash.startsWith("scrypt$")) && matches;
  } catch {
    return false;
  }
}

export function generateResetToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  return { rawToken, tokenHash };
}

export function hashResetToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}
