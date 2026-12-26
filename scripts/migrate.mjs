#!/usr/bin/env node
/**
 * GuruKhojo — Deploy-Time MySQL Migration Runner (Hardened)
 *
 * STRICT POLICY: Run this ONLY during deployment (CI/CD or release step).
 * Never import or execute migrations from Next.js runtime/API routes.
 *
 * Usage:
 *   node scripts/migrate.mjs                  # apply pending schema migrations (fails if MYSQL_* missing)
 *   node scripts/migrate.mjs --if-configured  # apply if MYSQL_* set; skip cleanly if absent (build hook)
 *   node scripts/migrate.mjs --status         # show applied vs pending migrations + drift
 *   node scripts/migrate.mjs --dry-run        # parse, validate order & destructive guards without executing
 *   node scripts/migrate.mjs --seed           # include *seed*.sql migrations
 *   node scripts/migrate.mjs --only-version=001 # apply migrations <= version (upgrade-path testing)
 *   node scripts/migrate.mjs --report=out.json  # write structured JSON migration report
 */

import fs from "node:fs";
import mysql from "mysql2/promise";
import {
  detectDestructiveStatements,
  listMigrations,
  loadEnvFile,
  splitSqlStatements,
  validateMigrationSequence,
} from "./migration-utils.mjs";

const rawArgs = process.argv.slice(2);
const flags = new Set(rawArgs.filter((a) => !a.includes("=")));
const getOpt = (prefix) => {
  const hit = rawArgs.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
};

const STATUS_ONLY = flags.has("--status");
const STRICT = flags.has("--strict");
const DRY_RUN = flags.has("--dry-run");
const INCLUDE_SEED = flags.has("--seed");
const IF_CONFIGURED = flags.has("--if-configured");
const MAX_VERSION = getOpt("--only-version=");
const REPORT_PATH = getOpt("--report=");
const ALLOW_DESTRUCTIVE = process.env.ALLOW_DESTRUCTIVE_MIGRATION === "true";

if (MAX_VERSION !== null && !/^\d{3,}$/.test(MAX_VERSION)) {
  console.error(`[MIGRATION FAILED] Invalid --only-version="${MAX_VERSION}" (expected digits like 001).`);
  process.exit(1);
}

function writeReport(report) {
  if (!REPORT_PATH) return;
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");
}

async function main() {
  loadEnvFile(".env.local");
  loadEnvFile(".env");

  let migrations = listMigrations({ includeSeed: INCLUDE_SEED });
  if (migrations.length === 0) {
    console.log("No migration files found.");
    return;
  }

  const seqErrors = validateMigrationSequence(migrations);
  if (seqErrors.length > 0) {
    throw new Error(`Migration sequence validation failed:\n  - ${seqErrors.join("\n  - ")}`);
  }

  const destructiveHits = [];
  for (const m of migrations) {
    for (const hit of detectDestructiveStatements(m.content)) {
      destructiveHits.push({ filename: m.filename, ...hit });
    }
  }
  if (destructiveHits.length > 0 && !ALLOW_DESTRUCTIVE) {
    const summary = destructiveHits
      .map((h) => `${h.filename}: ${h.type} (${h.preview})`)
      .join("\n  - ");
    throw new Error(
      `Destructive SQL blocked (set ALLOW_DESTRUCTIVE_MIGRATION=true only with explicit approval & verified backup):\n  - ${summary}`
    );
  }

  if (MAX_VERSION) {
    migrations = migrations.filter((m) => Number(m.version) <= Number(MAX_VERSION));
  }

  const expectedVersion = migrations[migrations.length - 1]?.version ?? null;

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

  if (INCLUDE_SEED && (process.env.APP_ENV === "production" || process.env.NODE_ENV === "production")) {
    throw new Error(
      "Refusing to run --seed (002_seed_reference_data.sql) in production. Use `npm run db:seed` (reference_data.sql) instead."
    );
  }
  const sslFlag = (process.env.MYSQL_SSL || "").trim().toLowerCase();
  const sslEnabled = sslFlag === "true" || sslFlag === "1" || sslFlag === "yes";
  const apkFlag = (process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL || "").trim().toLowerCase();
  const allowPublicKeyRetrieval = apkFlag === "true" || apkFlag === "1" || apkFlag === "yes";

  const report = {
    timestamp: new Date().toISOString(),
    database,
    previous_version: null,
    expected_version: expectedVersion,
    applied: [],
    skipped: [],
    pending: [],
    failed: null,
    unknown_applied_versions: [],
    status: "IN_PROGRESS",
  };

  const conn = await mysql.createConnection({
    host,
    port: Number(process.env.MYSQL_PORT || 3306),
    user,
    password: process.env.MYSQL_PASSWORD || "",
    database,
    charset: "utf8mb4",
    timezone: "Z",
    multipleStatements: false,
    ...(sslEnabled ? { ssl: { rejectUnauthorized: true } } : {}),
    ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
  });

  try {
    // Advisory lock prevents concurrent deployments from corrupting migration state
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

    const [appliedRowsRaw] = await conn.query(
      "SELECT version, filename, checksum, applied_at FROM schema_migrations"
    );
    const appliedRows = [...appliedRowsRaw].sort(
      (a, b) => Number(a.version) - Number(b.version)
    );
    const appliedMap = new Map(appliedRows.map((r) => [r.version, r]));
    const repoVersions = new Set(migrations.map((m) => m.version));
    report.previous_version =
      appliedRows.length > 0 ? appliedRows[appliedRows.length - 1].version : "NONE";

    for (const r of appliedRows) {
      if (!INCLUDE_SEED && String(r.filename).toLowerCase().includes("seed")) continue;
      if (!MAX_VERSION && !repoVersions.has(r.version)) {
        report.unknown_applied_versions.push(`${r.version} (${r.filename})`);
      }
    }

    if (STATUS_ONLY) {
      console.log(`Migration status (current=${report.previous_version}, expected=${expectedVersion}):`);
      let hasDrift = false;
      for (const m of migrations) {
        const prev = appliedMap.get(m.version);
        if (prev) {
          const drift = prev.checksum !== m.checksum ? " [CHECKSUM DRIFT!]" : "";
          if (drift) hasDrift = true;
          console.log(`  [APPLIED] ${m.filename} (${prev.applied_at})${drift}`);
          report.skipped.push(m.filename);
        } else {
          console.log(`  [PENDING] ${m.filename}`);
          report.pending.push(m.filename);
        }
      }
      if (report.unknown_applied_versions.length > 0) {
        console.warn(
          `  [WARN] DB contains applied migration(s) absent from repo: ${report.unknown_applied_versions.join(", ")}`
        );
      }
      report.status = report.pending.length === 0 ? "UP_TO_DATE" : "PENDING";
      writeReport(report);
      if (STRICT && (hasDrift || report.pending.length > 0 || report.unknown_applied_versions.length > 0)) {
        throw new Error(
          `Migration status strict check failed (pending=${report.pending.length}, drift=${hasDrift}, unknown=${report.unknown_applied_versions.length}).`
        );
      }
      return;
    }

    let appliedCount = 0;
    for (const m of migrations) {
      const prev = appliedMap.get(m.version);
      if (prev) {
        if (prev.checksum !== m.checksum) {
          report.failed = { filename: m.filename, error: "CHECKSUM_DRIFT" };
          report.status = "FAILED";
          writeReport(report);
          throw new Error(
            `Checksum drift detected for already-applied migration ${m.filename}. Never edit applied migrations — create a new numbered file instead.`
          );
        }
        console.log(`  [SKIP] ${m.filename} (already applied)`);
        report.skipped.push(m.filename);
        continue;
      }

      const statements = splitSqlStatements(m.content);
      console.log(`  [APPLY] ${m.filename} (${statements.length} statements)...`);
      for (const stmt of statements) {
        try {
          await conn.query(stmt);
        } catch (err) {
          const preview = stmt.replace(/\s+/g, " ").slice(0, 120);
          const msg = `${err instanceof Error ? err.message : err}\n    at statement: ${preview}...`;
          report.failed = { filename: m.filename, error: msg };
          report.status = "FAILED";
          writeReport(report);
          throw new Error(msg);
        }
      }

      await conn.query("SET time_zone = '+00:00'");
      await conn.query(
        "INSERT INTO schema_migrations (version, filename, checksum) VALUES (?, ?, ?)",
        [m.version, m.filename, m.checksum]
      );
      report.applied.push(m.filename);
      appliedCount += 1;
      console.log(`  [DONE] ${m.filename}`);
    }

    report.status = "SUCCESS";
    writeReport(report);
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
