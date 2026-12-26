#!/usr/bin/env node
/**
 * GuruKhojo — Zero-Manual-SQL Initial MAIN_ADMIN Bootstrap (Deploy-Time Only)
 *
 * Automatically promotes or creates the initial MAIN_ADMIN from environment
 * variables when NO active MAIN_ADMIN exists yet. Once an active MAIN_ADMIN
 * exists, this script is a permanent no-op so leaving the env vars set is safe.
 *
 * Env vars (all optional; configure in Hostinger hPanel / GitHub Secrets):
 *   BOOTSTRAP_ADMIN_EMAIL   — operator's real verified email (recommended for EMAIL_ONLY)
 *   BOOTSTRAP_ADMIN_MOBILE  — operator's real 10-digit Indian mobile (optional)
 *   BOOTSTRAP_ADMIN_NAME    — display name (falls back to NEXT_PUBLIC_OPERATOR_NAME, "Main Admin")
 *
 * Usage:
 *   node scripts/bootstrap-admin.mjs                  # run (fails if MYSQL_* missing)
 *   node scripts/bootstrap-admin.mjs --if-configured  # skip cleanly when env/DB absent
 *   node scripts/bootstrap-admin.mjs --dry-run        # validate env format without DB
 */

import crypto from "node:crypto";
import mysql from "mysql2/promise";
import { loadEnvFile } from "./migration-utils.mjs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_RE = /^[6-9]\d{9}$/;

function uuidv7() {
  const bytes = crypto.randomBytes(16);
  const ts = BigInt(Date.now());
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function maskEmail(email) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

function maskMobile(mobile) {
  return `******${mobile.slice(-4)}`;
}

const flags = new Set(process.argv.slice(2));
const DRY_RUN = flags.has("--dry-run");
const IF_CONFIGURED = flags.has("--if-configured");

async function main() {
  loadEnvFile(".env.local");
  loadEnvFile(".env");

  const rawEmail = (process.env.BOOTSTRAP_ADMIN_EMAIL || "").trim().toLowerCase();
  const digits = (process.env.BOOTSTRAP_ADMIN_MOBILE || "").replace(/\D/g, "");
  const rawMobile = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  const fullName =
    (process.env.BOOTSTRAP_ADMIN_NAME || process.env.NEXT_PUBLIC_OPERATOR_NAME || "Main Admin")
      .trim()
      .slice(0, 120) || "Main Admin";

  if (!rawEmail && !rawMobile) {
    console.log(
      "[BOOTSTRAP SKIP] BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_MOBILE not set — skipping initial admin bootstrap."
    );
    return;
  }

  if (rawEmail && !EMAIL_RE.test(rawEmail)) {
    throw new Error("BOOTSTRAP_ADMIN_EMAIL is not a valid email address.");
  }
  if (rawMobile && !MOBILE_RE.test(rawMobile)) {
    throw new Error("BOOTSTRAP_ADMIN_MOBILE must be a valid 10-digit Indian mobile number.");
  }

  if (DRY_RUN) {
    const targets = [
      rawEmail ? maskEmail(rawEmail) : null,
      rawMobile ? maskMobile(rawMobile) : null,
    ].filter(Boolean);
    console.log(`[BOOTSTRAP DRY RUN] Validated target (${targets.join(", ")}).`);
    return;
  }

  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;
  if (!host || !user || !database) {
    if (IF_CONFIGURED) {
      console.log("[BOOTSTRAP SKIP] MYSQL_* not set — skipping initial admin bootstrap.");
      return;
    }
    throw new Error("Missing MYSQL_HOST, MYSQL_USER, or MYSQL_DATABASE.");
  }

  const sslFlag = (process.env.MYSQL_SSL || "").trim().toLowerCase();
  const sslEnabled = sslFlag === "true" || sslFlag === "1" || sslFlag === "yes";
  const apkFlag = (process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL || "").trim().toLowerCase();
  const allowPublicKeyRetrieval = apkFlag === "true" || apkFlag === "1" || apkFlag === "yes";

  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    user,
    password: process.env.MYSQL_PASSWORD || "",
    database,
    charset: "utf8mb4",
    timezone: "Z",
    ...(sslEnabled ? { ssl: { rejectUnauthorized: true } } : {}),
    ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
  });

  try {
    const [[lockRow]] = await conn.query(
      "SELECT GET_LOCK('gurukhojo_bootstrap_admin', 30) AS acquired"
    );
    if (!lockRow || Number(lockRow.acquired) !== 1) {
      throw new Error("Could not acquire bootstrap lock (another deploy may be running).");
    }

    const [[adminCount]] = await conn.query(
      "SELECT COUNT(*) AS cnt FROM users WHERE role = 'MAIN_ADMIN' AND account_status = 'ACTIVE' AND deleted_at IS NULL"
    );
    if (Number(adminCount?.cnt ?? 0) > 0) {
      console.log("[BOOTSTRAP SKIP] Active MAIN_ADMIN already exists — no changes made.");
      return;
    }

    const conditions = [];
    const params = [];
    if (rawEmail) {
      conditions.push("email = ?");
      params.push(rawEmail);
    }
    if (rawMobile) {
      conditions.push("mobile = ?");
      params.push(rawMobile);
    }

    const [matches] = await conn.query(
      `SELECT id FROM users WHERE (${conditions.join(" OR ")}) AND deleted_at IS NULL LIMIT 2`,
      params
    );
    if (matches.length > 1) {
      throw new Error(
        "BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_MOBILE matched two different existing accounts. Set only one to avoid ambiguity."
      );
    }

    await conn.beginTransaction();
    let adminId;
    let action;
    if (matches.length > 0) {
      adminId = matches[0].id;
      action = "BOOTSTRAP_MAIN_ADMIN_PROMOTED";
      await conn.query(
        `UPDATE users
         SET role = 'MAIN_ADMIN',
             account_status = 'ACTIVE',
             email_verified = IF(? IS NOT NULL AND (email IS NULL OR email = ?), 1, email_verified),
             email = COALESCE(email, ?),
             mobile_verified = IF(? IS NOT NULL AND (mobile IS NULL OR mobile = ?), 1, mobile_verified),
             mobile = COALESCE(mobile, ?)
         WHERE id = ?`,
        [
          rawEmail || null,
          rawEmail || null,
          rawEmail || null,
          rawMobile || null,
          rawMobile || null,
          rawMobile || null,
          adminId,
        ]
      );
    } else {
      adminId = uuidv7();
      action = "BOOTSTRAP_MAIN_ADMIN_CREATED";
      await conn.query(
        `INSERT INTO users (id, mobile, mobile_verified, email, email_verified, role, account_status, full_name)
         VALUES (?, ?, ?, ?, ?, 'MAIN_ADMIN', 'ACTIVE', ?)`,
        [
          adminId,
          rawMobile || null,
          rawMobile ? 1 : 0,
          rawEmail || null,
          rawEmail ? 1 : 0,
          fullName,
        ]
      );
    }

    await conn.query(
      `INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, new_value)
       VALUES (?, ?, ?, 'users', ?, ?)`,
      [
        uuidv7(),
        adminId,
        action,
        adminId,
        JSON.stringify({
          channel_email: Boolean(rawEmail),
          channel_mobile: Boolean(rawMobile),
        }),
      ]
    );
    await conn.commit();

    const targets = [
      rawEmail ? maskEmail(rawEmail) : null,
      rawMobile ? maskMobile(rawMobile) : null,
    ].filter(Boolean);
    console.log(`[BOOTSTRAP DONE] ${action} (${targets.join(", ")}).`);
  } finally {
    await conn.query("SELECT RELEASE_LOCK('gurukhojo_bootstrap_admin')").catch(() => {});
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`[BOOTSTRAP FAILED] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
