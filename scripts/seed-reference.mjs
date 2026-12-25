#!/usr/bin/env node
/**
 * GuruKhojo — Production-Safe One-Time Reference Data Seeder
 *
 * Seeds ONLY geographic & subject taxonomy reference data from
 * `database/mysql/seeds/reference_data.sql`, tracked in `schema_seeds` so:
 *   - Runs automatically ONCE per database (deleted rows stay deleted).
 *   - Deduplicates against both fixed UUIDs and manually added natural keys.
 *   - Refuses destructive SQL or any table outside the 6 reference tables.
 *
 * Usage:
 *   node scripts/seed-reference.mjs                  # apply once if not yet recorded
 *   node scripts/seed-reference.mjs --if-configured  # skip cleanly when MYSQL_* absent
 *   node scripts/seed-reference.mjs --dry-run        # validate SQL without DB
 *   node scripts/seed-reference.mjs --report=out.json
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import {
  detectDestructiveStatements,
  loadEnvFile,
  sha256,
  splitSqlStatements,
} from "./migration-utils.mjs";

export const REFERENCE_SEED_KEY = "reference_data_v1";
export const REFERENCE_SEED_PATH = path.resolve(
  process.cwd(),
  "database/mysql/seeds/reference_data.sql"
);

const ALLOWED_REFERENCE_TABLES = new Set([
  "cities",
  "areas",
  "subject_categories",
  "boards",
  "levels",
  "subjects",
]);

function validateReferenceSeedStatements(sql) {
  const destructive = detectDestructiveStatements(sql);
  if (destructive.length > 0) {
    const summary = destructive.map((h) => `${h.type} (${h.preview})`).join("; ");
    throw new Error(`Destructive SQL blocked in reference seed: ${summary}`);
  }

  const statements = splitSqlStatements(sql);
  for (const stmt of statements) {
    if (/^SET\s+NAMES\s+utf8mb4$/i.test(stmt)) continue;
    const insertIgnore = stmt.match(/^INSERT\s+IGNORE\s+INTO\s+`?([a-z_][a-z0-9_]*)`?/i);
    const insertNotExists = stmt.match(
      /^INSERT\s+INTO\s+`?([a-z_][a-z0-9_]*)`?[\s\S]*\bSELECT\b[\s\S]*\bNOT\s+EXISTS\b/i
    );
    const match = insertIgnore || insertNotExists;
    if (!match) {
      const preview = stmt.replace(/\s+/g, " ").slice(0, 100);
      throw new Error(
        `Reference seed only permits SET NAMES utf8mb4, INSERT IGNORE INTO, or INSERT INTO ... SELECT ... WHERE NOT EXISTS. Blocked: ${preview}`
      );
    }
    const table = match[1].toLowerCase();
    if (!ALLOWED_REFERENCE_TABLES.has(table)) {
      throw new Error(
        `Refusing to seed non-reference table "${table}" in production-safe reference seed.`
      );
    }
  }
  return statements;
}

const rawArgs = process.argv.slice(2);
const flags = new Set(rawArgs.filter((a) => !a.includes("=")));
const getOpt = (prefix) => {
  const hit = rawArgs.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
};

const DRY_RUN = flags.has("--dry-run");
const IF_CONFIGURED = flags.has("--if-configured");
const REPORT_PATH = getOpt("--report=");

function writeReport(report) {
  if (!REPORT_PATH) return;
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");
}

async function main() {
  loadEnvFile(".env.local");
  loadEnvFile(".env");

  if (!fs.existsSync(REFERENCE_SEED_PATH)) {
    throw new Error(`Reference seed file not found: ${REFERENCE_SEED_PATH}`);
  }

  const sql = fs.readFileSync(REFERENCE_SEED_PATH, "utf8");
  const checksum = sha256(sql);
  const statements = validateReferenceSeedStatements(sql);

  if (DRY_RUN) {
    console.log(
      `[SEED DRY RUN] ${REFERENCE_SEED_KEY} (${statements.length} statements, sha256:${checksum.slice(0, 12)}) — safe one-time reference SQL verified.`
    );
    return;
  }

  if (IF_CONFIGURED && process.env.RUN_SEED_ON_BUILD === "false") {
    console.log("[SKIP] RUN_SEED_ON_BUILD=false — skipping deploy-time reference seed during build.");
    return;
  }

  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;
  if (!host || !user || !database) {
    if (IF_CONFIGURED) {
      console.log("[SKIP] MYSQL_HOST / MYSQL_USER / MYSQL_DATABASE not set — skipping build-time reference seed.");
      return;
    }
    throw new Error(
      "Missing MYSQL_HOST, MYSQL_USER, or MYSQL_DATABASE. Refusing to run reference seed."
    );
  }

  const sslEnabled = process.env.MYSQL_SSL === "true";
  const allowPublicKeyRetrieval =
    process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === "true";

  const report = {
    timestamp: new Date().toISOString(),
    database,
    seed_key: REFERENCE_SEED_KEY,
    seed_file: "database/mysql/seeds/reference_data.sql",
    checksum: checksum.slice(0, 12),
    statements: statements.length,
    rows_inserted: 0,
    skipped_already_applied: false,
    status: "IN_PROGRESS",
  };

  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    user,
    password: process.env.MYSQL_PASSWORD || "",
    database,
    charset: "utf8mb4",
    timezone: "+05:30",
    multipleStatements: false,
    ...(sslEnabled ? { ssl: { rejectUnauthorized: true } } : {}),
    ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
  });

  try {
    const [[lockRow]] = await conn.query(
      "SELECT GET_LOCK('gurukhojo_deploy_seed', 30) AS acquired"
    );
    if (!lockRow || Number(lockRow.acquired) !== 1) {
      throw new Error("Could not acquire seed lock (another deploy may be running).");
    }

    const [existing] = await conn.query(
      "SELECT seed_key, applied_at FROM schema_seeds WHERE seed_key = ? LIMIT 1",
      [REFERENCE_SEED_KEY]
    );
    if (existing.length > 0) {
      report.skipped_already_applied = true;
      report.status = "SKIPPED";
      writeReport(report);
      console.log(
        `[SEED SKIP] ${REFERENCE_SEED_KEY} already applied (${existing[0].applied_at}) — preserving existing data and deletions.`
      );
      return;
    }

    for (const stmt of statements) {
      try {
        const [result] = await conn.query(stmt);
        if (result && typeof result === "object" && "affectedRows" in result) {
          report.rows_inserted += Number(result.affectedRows) || 0;
        }
      } catch (err) {
        const preview = stmt.replace(/\s+/g, " ").slice(0, 120);
        const msg = `${err instanceof Error ? err.message : err}\n    at statement: ${preview}...`;
        report.status = "FAILED";
        report.error = msg;
        writeReport(report);
        throw new Error(msg);
      }
    }

    await conn.query(
      "INSERT INTO schema_seeds (seed_key, checksum, rows_applied) VALUES (?, ?, ?)",
      [REFERENCE_SEED_KEY, checksum, report.rows_inserted]
    );

    report.status = "SUCCESS";
    writeReport(report);
    console.log(
      `[SEED DONE] ${REFERENCE_SEED_KEY} applied once (${report.rows_inserted} new row(s) inserted; future deploys will skip it).`
    );
  } finally {
    await conn.query("SELECT RELEASE_LOCK('gurukhojo_deploy_seed')").catch(() => {});
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`[SEED FAILED] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
