#!/usr/bin/env node
/**
 * GuruKhojo — Deploy-Time MySQL Migration Runner
 *
 * STRICT POLICY: Run this ONLY during deployment (CI/CD or release step).
 * Never import or execute migrations from Next.js runtime/API routes.
 *
 * Usage:
 *   node scripts/migrate.mjs                 # apply pending schema migrations (fails if MYSQL_* missing)
 *   node scripts/migrate.mjs --if-configured # apply if MYSQL_* set; skip cleanly if absent (build hook)
 *   node scripts/migrate.mjs --status        # show applied vs pending migrations
 *   node scripts/migrate.mjs --dry-run       # parse & validate without executing
 *   node scripts/migrate.mjs --seed          # include *seed*.sql migrations
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import mysql from "mysql2/promise";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "database/mysql/migrations");
const args = new Set(process.argv.slice(2));
const STATUS_ONLY = args.has("--status");
const DRY_RUN = args.has("--dry-run");
const INCLUDE_SEED = args.has("--seed");
const IF_CONFIGURED = args.has("--if-configured");

/** Load .env.local / .env automatically if MYSQL_* vars are not already set. */
function loadEnvFile(filename) {
  const fullPath = path.resolve(process.cwd(), filename);
  if (!fs.existsSync(fullPath)) return;
  const content = fs.readFileSync(fullPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function stripTrailingComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inDouble && line[i - 1] !== "\\") inSingle = !inSingle;
    else if (ch === '"' && !inSingle && line[i - 1] !== "\\") inDouble = !inDouble;
    else if (!inSingle && !inDouble && ch === "-" && line[i + 1] === "-") {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Split a MySQL script into executable statements, supporting `DELIMITER $$`
 * blocks used for triggers and stored procedures.
 */
function splitSqlStatements(sql) {
  const statements = [];
  let delimiter = ";";
  let buffer = "";

  for (const rawLine of sql.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const delimMatch = trimmed.match(/^DELIMITER\s+(.+)$/i);
    if (delimMatch) {
      if (buffer.trim()) {
        statements.push(buffer.trim());
        buffer = "";
      }
      delimiter = delimMatch[1].trim();
      continue;
    }

    const codeOnly = stripTrailingComment(rawLine).trimEnd();
    const codeTrimmed = codeOnly.trim();
    if (!codeTrimmed) {
      continue;
    }

    buffer += codeOnly + "\n";

    if (codeTrimmed.endsWith(delimiter)) {
      const idx = buffer.lastIndexOf(delimiter);
      const stmt = buffer.slice(0, idx).trim();
      if (stmt) statements.push(stmt);
      buffer = "";
    }
  }

  if (buffer.trim()) {
    statements.push(buffer.trim());
  }
  return statements;
}

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function listMigrations() {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
  }
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .filter((f) => INCLUDE_SEED || !f.toLowerCase().includes("seed"))
    .sort()
    .map((filename) => {
      const fullPath = path.join(MIGRATIONS_DIR, filename);
      const content = fs.readFileSync(fullPath, "utf8");
      const version = filename.split("_")[0];
      return {
        version,
        filename,
        checksum: sha256(content),
        content,
      };
    });
}

async function main() {
  loadEnvFile(".env.local");
  loadEnvFile(".env");

  const migrations = listMigrations();
  if (migrations.length === 0) {
    console.log("No migration files found.");
    return;
  }

  if (DRY_RUN) {
    console.log(`[DRY RUN] Found ${migrations.length} migration file(s):`);
    for (const m of migrations) {
      const stmts = splitSqlStatements(m.content);
      console.log(`  - ${m.filename} (${stmts.length} statements, sha256:${m.checksum.slice(0, 12)})`);
    }
    return;
  }

  if (IF_CONFIGURED && process.env.RUN_MIGRATIONS_ON_BUILD === "false") {
    console.log("[SKIP] RUN_MIGRATIONS_ON_BUILD=false — skipping deploy-time migrations during build.");
    return;
  }

  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;
  if (!host || !user || !database) {
    if (IF_CONFIGURED) {
      console.log("[SKIP] MYSQL_HOST / MYSQL_USER / MYSQL_DATABASE not set — skipping build-time migrations.");
      return;
    }
    throw new Error(
      "Missing MYSQL_HOST, MYSQL_USER, or MYSQL_DATABASE. Refusing to run deployment migrations."
    );
  }

  const sslEnabled = process.env.MYSQL_SSL === "true";
  const allowPublicKeyRetrieval =
    process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL === "true";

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
    // Acquire advisory lock so concurrent deploys never race migrations
    const [[lockRow]] = await conn.query(
      "SELECT GET_LOCK('gurukhojo_deploy_migrations', 30) AS acquired"
    );
    if (!lockRow || Number(lockRow.acquired) !== 1) {
      throw new Error("Could not acquire migration lock (another deploy may be running).");
    }

    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    VARCHAR(32)  NOT NULL,
        filename   VARCHAR(255) NOT NULL,
        checksum   CHAR(64)     NOT NULL,
        applied_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (version)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [appliedRows] = await conn.query(
      "SELECT version, filename, checksum, applied_at FROM schema_migrations ORDER BY version"
    );
    const appliedMap = new Map(appliedRows.map((r) => [r.version, r]));

    if (STATUS_ONLY) {
      console.log("Migration status:");
      for (const m of migrations) {
        const prev = appliedMap.get(m.version);
        if (prev) {
          const drift = prev.checksum !== m.checksum ? " [CHECKSUM DRIFT!]" : "";
          console.log(`  [APPLIED] ${m.filename} (${prev.applied_at})${drift}`);
        } else {
          console.log(`  [PENDING] ${m.filename}`);
        }
      }
      return;
    }

    let appliedCount = 0;
    for (const m of migrations) {
      const prev = appliedMap.get(m.version);
      if (prev) {
        if (prev.checksum !== m.checksum) {
          throw new Error(
            `Checksum drift detected for already-applied migration ${m.filename}. Never edit applied migrations — create a new numbered file instead.`
          );
        }
        console.log(`  [SKIP] ${m.filename} (already applied)`);
        continue;
      }

      const statements = splitSqlStatements(m.content);
      console.log(`  [APPLY] ${m.filename} (${statements.length} statements)...`);
      for (const stmt of statements) {
        try {
          await conn.query(stmt);
        } catch (err) {
          const preview = stmt.replace(/\s+/g, " ").slice(0, 120);
          throw new Error(
            `${err instanceof Error ? err.message : err}\n    at statement: ${preview}...`
          );
        }
      }

      await conn.query(
        "INSERT INTO schema_migrations (version, filename, checksum) VALUES (?, ?, ?)",
        [m.version, m.filename, m.checksum]
      );
      appliedCount += 1;
      console.log(`  [DONE] ${m.filename}`);
    }

    console.log(
      appliedCount === 0
        ? "Database is already up to date."
        : `Applied ${appliedCount} migration(s) successfully.`
    );
  } finally {
    await conn.query("SELECT RELEASE_LOCK('gurukhojo_deploy_migrations')").catch(() => {});
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`[MIGRATION FAILED] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
