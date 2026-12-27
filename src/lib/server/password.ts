// Zero-dependency agile password hashing & policy utilities.
// Default: Node.js built-in scrypt (N=32768, r=8, p=1) — works identically on Node 20/22/24/26
// with zero native node-gyp toolchain, while verifying legacy N=16384 hashes transparently.
// Opt-in Argon2id: set PASSWORD_HASH_ALG=argon2id on Node 24.7+/26+ (native crypto.argon2).
import crypto from "node:crypto";

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_BYTES = 16;

// OWASP Password Storage Cheat Sheet minimum recommended Argon2id parameters (19 MiB, t=2, p=1)
const ARGON2_MEMORY_KIB = 19456;
const ARGON2_PASSES = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LEN = 32;

type NativeArgon2Fn = (
  algorithm: "argon2id",
  options: {
    message: Buffer;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  cb: (err: Error | null, derived: Buffer) => void
) => void;

function getNativeArgon2(): NativeArgon2Fn | null {
  const fn = (crypto as unknown as { argon2?: NativeArgon2Fn }).argon2;
  return typeof fn === "function" ? fn : null;
}

export function isArgon2idSupported(): boolean {
  return getNativeArgon2() !== null;
}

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
      { N: n, r, p, maxmem: 128 * 1024 * 1024 },
      (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      }
    );
  });
}

function argon2idAsync(
  password: string,
  saltHex: string,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number
): Promise<Buffer> {
  const fn = getNativeArgon2();
  if (!fn) {
    return Promise.reject(new Error("Native Argon2id is not supported on this Node.js runtime."));
  }
  return new Promise((resolve, reject) => {
    fn(
      "argon2id",
      {
        message: Buffer.from(password, "utf8"),
        nonce: Buffer.from(saltHex, "hex"),
        parallelism,
        tagLength,
        memory,
        passes,
      },
      (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      }
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const saltHex = crypto.randomBytes(SALT_BYTES).toString("hex");
  const preferred = (process.env.PASSWORD_HASH_ALG || "").trim().toLowerCase();
  if (preferred === "argon2id" && isArgon2idSupported()) {
    const key = await argon2idAsync(
      password,
      saltHex,
      ARGON2_MEMORY_KIB,
      ARGON2_PASSES,
      ARGON2_PARALLELISM,
      ARGON2_TAG_LEN
    );
    return `argon2id$${ARGON2_MEMORY_KIB}$${ARGON2_PASSES}$${ARGON2_PARALLELISM}$${saltHex}$${key.toString("hex")}`;
  }
  const key = await scryptAsync(password, saltHex, SCRYPT_N, SCRYPT_R, SCRYPT_P, KEY_LEN);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${key.toString("hex")}`;
}

export function needsPasswordRehash(storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const preferred = (process.env.PASSWORD_HASH_ALG || "").trim().toLowerCase();
  if (preferred === "argon2id" && isArgon2idSupported()) {
    return !storedHash.startsWith("argon2id$");
  }
  if (storedHash.startsWith("scrypt$")) {
    const parts = storedHash.split("$");
    return Number(parts[1]) < SCRYPT_N;
  }
  return false;
}

export async function verifyPassword(password: string, storedHash: string | null | undefined): Promise<boolean> {
  if (typeof password !== "string" || !password || password.length > 128) return false;
  const isArgon2 = Boolean(storedHash && storedHash.startsWith("argon2id$"));
  const isScrypt = Boolean(storedHash && storedHash.startsWith("scrypt$"));
  const candidate = isArgon2 || isScrypt ? String(storedHash) : DUMMY_PASSWORD_HASH;
  const parts = candidate.split("$");
  if (parts.length !== 6) return false;
  const [alg, p1Str, p2Str, p3Str, saltHex, keyHex] = parts;
  const p1 = Number(p1Str);
  const p2 = Number(p2Str);
  const p3 = Number(p3Str);
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(keyHex) || keyHex.length % 2 !== 0) {
    return false;
  }
  try {
    const expected = Buffer.from(keyHex, "hex");
    if (alg === "argon2id") {
      if (
        !Number.isInteger(p1) || p1 < 4096 || p1 > 262144 ||
        !Number.isInteger(p2) || p2 < 1 || p2 > 16 ||
        !Number.isInteger(p3) || p3 < 1 || p3 > 8 ||
        !isArgon2idSupported()
      ) {
        return false;
      }
      const derived = await argon2idAsync(password, saltHex, p1, p2, p3, expected.length);
      return isArgon2 && crypto.timingSafeEqual(derived, expected);
    }
    if (!Number.isInteger(p1) || !Number.isInteger(p2) || !Number.isInteger(p3) || p1 < 1024 || p1 > 131072) {
      return false;
    }
    const derived = await scryptAsync(password, saltHex, p1, p2, p3, expected.length);
    const matches = crypto.timingSafeEqual(derived, expected);
    // Always return false if we ran against DUMMY_PASSWORD_HASH.
    return isScrypt && matches;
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
