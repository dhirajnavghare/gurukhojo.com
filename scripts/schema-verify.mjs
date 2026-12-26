#!/usr/bin/env node
/**
 * GuruKhojo — Automated Database Schema Verification Tool
 *
 * Compares:
 *   1. Migration sequence, destructive SQL safety, and expected schema manifest (from 001..N SQL)
 *   2. Application SQL table references & critical ENUM consistency
 *   3. Actual live MySQL / MariaDB `information_schema` (when not run with --static)
 *
 * Usage:
 *   node scripts/schema-verify.mjs --static                # offline CI / quality-gate verification
 *   node scripts/schema-verify.mjs --report=schema.json    # live DB verification against MYSQL_*
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import {
  detectDestructiveStatements,
  findMissingTablesInCode,
  listMigrations,
  loadEnvFile,
  parseExpectedSchema,
  validateMigrationSequence,
} from "./migration-utils.mjs";

const rawArgs = process.argv.slice(2);
const STATIC_ONLY = rawArgs.includes("--static");
const IF_CONFIGURED = rawArgs.includes("--if-configured");
const REPORT_OPT = rawArgs.find((a) => a.startsWith("--report="));
const REPORT_PATH = REPORT_OPT ? REPORT_OPT.slice("--report=".length) : null;

function writeReport(report) {
  if (!REPORT_PATH) return;
  fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2) + "\n", "utf8");
}

function checkCodeEnumSync() {
  const errors = [];
  const profileRoute = path.resolve(process.cwd(), "src/app/api/v1/tutor/profile/route.ts");
  if (fs.existsSync(profileRoute)) {
    const src = fs.readFileSync(profileRoute, "utf8");
    if (src.includes('"ONE_ON_ONE"')) {
      errors.push("tutor/profile/route.ts uses ONE_ON_ONE instead of SQL ENUM ('SINGLE','GROUP').");
    }
  }
  const privacyResolve = path.resolve(
    process.cwd(),
    "src/app/api/v1/admin/privacy-requests/[id]/resolve/route.ts"
  );
  if (fs.existsSync(privacyResolve)) {
    const src = fs.readFileSync(privacyResolve, "utf8");
    if (!src.includes("COMPLETED")) {
      errors.push("privacy-requests resolve route does not match ENUM ('OPEN','IN_PROGRESS','COMPLETED','REJECTED').");
    }
  }
  return errors;
}

async function main() {
  loadEnvFile(".env.local");
  loadEnvFile(".env");

  const migrations = listMigrations({ includeSeed: false });
  const expectedVersion = migrations[migrations.length - 1]?.version ?? null;
  const seqErrors = validateMigrationSequence(migrations);
  const destructiveHits = migrations.flatMap((m) =>
    detectDestructiveStatements(m.content).map((h) => `${m.filename}: ${h.type}`)
  );
  const schema = parseExpectedSchema(migrations);
  const missingCodeTables = findMissingTablesInCode(schema);
  const enumErrors = checkCodeEnumSync();

  const staticErrors = [
    ...seqErrors,
    ...schema.duplicateColumns.map((d) => `Duplicate ADD COLUMN detected: ${d}.`),
    ...(destructiveHits.length > 0 && process.env.ALLOW_DESTRUCTIVE_MIGRATION !== "true"
      ? [`Destructive SQL detected: ${destructiveHits.join(", ")}`]
      : []),
    ...missingCodeTables.map((m) => `Table "${m.table}" referenced in ${m.file} has no migration.`),
    ...enumErrors,
  ];

  const report = {
    timestamp: new Date().toISOString(),
    mode: STATIC_ONLY ? "static" : "live",
    expected_version: expectedVersion,
    current_version: null,
    expected_counts: {
      migrations: migrations.length,
      tables: schema.tables.size,
      views: schema.views.size,
      triggers: schema.triggers.size,
    },
    pending_migrations: [],
    checksum_drift: [],
    missing_tables: [],
    missing_columns: [],
    nullability_mismatches: [],
    missing_views: [],
    missing_triggers: [],
    missing_indexes: [],
    missing_foreign_keys: [],
    extra_tables: [],
    static_errors: staticErrors,
    status: "PENDING",
  };

  if (STATIC_ONLY) {
    console.log(
      `[SCHEMA STATIC] Expected v${expectedVersion}: ${schema.tables.size} tables, ${schema.views.size} views, ${schema.triggers.size} triggers (${migrations.length} migrations)`
    );
    if (staticErrors.length > 0) {
      report.status = "FAILED";
      writeReport(report);
      console.error("[SCHEMA STATIC FAILED]\n  - " + staticErrors.join("\n  - "));
      process.exit(1);
    }
    report.status = "PASS";
    writeReport(report);
    console.log("[SCHEMA STATIC] PASS — zero missing migrations, zero destructive SQL, zero enum/table drift.");
    return;
  }

  const host = process.env.MYSQL_HOST;
  const user = process.env.MYSQL_USER;
  const database = process.env.MYSQL_DATABASE;
  if (!host || !user || !database) {
    if (IF_CONFIGURED) {
      console.log("[SKIP] MYSQL_HOST / MYSQL_USER / MYSQL_DATABASE not set — skipping live schema verify.");
      return;
    }
    throw new Error("Missing MYSQL_HOST, MYSQL_USER, or MYSQL_DATABASE for live schema verification.");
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
    timezone: "Z",
    ...(sslEnabled ? { ssl: { rejectUnauthorized: true } } : {}),
    ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
  });

  try {
    // 1. Verify migration history (numeric version sort)
    const [migRowsRaw] = await conn.query(
      "SELECT version, filename, checksum FROM schema_migrations"
    );
    const migRows = [...migRowsRaw].sort((a, b) => Number(a.version) - Number(b.version));
    const appliedMap = new Map(migRows.map((r) => [r.version, r]));
    report.current_version = migRows.length > 0 ? migRows[migRows.length - 1].version : "NONE";

    for (const m of migrations) {
      const prev = appliedMap.get(m.version);
      if (!prev) report.pending_migrations.push(m.filename);
      else if (prev.checksum !== m.checksum) report.checksum_drift.push(m.filename);
    }

    // 2. Inspect actual tables & views
    const [tableRows] = await conn.query(
      "SELECT TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()"
    );
    const actualTables = new Set();
    const actualViews = new Set();
    for (const r of tableRows) {
      const name = String(r.TABLE_NAME).toLowerCase();
      if (r.TABLE_TYPE === "VIEW") actualViews.add(name);
      else actualTables.add(name);
    }

    for (const expectedTable of schema.tables.keys()) {
      if (!actualTables.has(expectedTable)) report.missing_tables.push(expectedTable);
    }
    for (const t of actualTables) {
      if (t !== "schema_migrations" && !schema.tables.has(t)) report.extra_tables.push(t);
    }
    for (const expectedView of schema.views) {
      if (!actualViews.has(expectedView)) report.missing_views.push(expectedView);
    }

    // 3. Inspect actual columns & nullability
    const [colRows] = await conn.query(
      "SELECT TABLE_NAME, COLUMN_NAME, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()"
    );
    const actualCols = new Map(); // table -> Map<col, nullableBool>
    for (const r of colRows) {
      const t = String(r.TABLE_NAME).toLowerCase();
      if (!actualCols.has(t)) actualCols.set(t, new Map());
      actualCols.get(t).set(String(r.COLUMN_NAME).toLowerCase(), r.IS_NULLABLE === "YES");
    }

    for (const [tblName, spec] of schema.tables.entries()) {
      if (!actualTables.has(tblName)) continue;
      const gotCols = actualCols.get(tblName) || new Map();
      for (const [colName, colSpec] of spec.columns.entries()) {
        if (!gotCols.has(colName)) {
          report.missing_columns.push(`${tblName}.${colName}`);
        } else if (colSpec.nullable !== null && gotCols.get(colName) !== colSpec.nullable) {
          report.nullability_mismatches.push(
            `${tblName}.${colName} (expected ${colSpec.nullable ? "NULL" : "NOT NULL"}, got ${gotCols.get(colName) ? "NULL" : "NOT NULL"})`
          );
        }
      }
    }

    // 4. Inspect actual indexes + uniqueness
    const [idxRows] = await conn.query(
      "SELECT DISTINCT TABLE_NAME, INDEX_NAME, NON_UNIQUE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()"
    );
    const actualIdx = new Set(
      idxRows.map((r) => `${String(r.TABLE_NAME).toLowerCase()}.${String(r.INDEX_NAME).toLowerCase()}`)
    );
    for (const [tblName, spec] of schema.tables.entries()) {
      if (!actualTables.has(tblName)) continue;
      for (const idxName of spec.indexes) {
        if (!actualIdx.has(`${tblName}.${idxName}`)) {
          report.missing_indexes.push(`${tblName}.${idxName}`);
        }
      }
    }

    // 4b. Inspect actual foreign keys
    const [fkRows] = await conn.query(
      `SELECT TABLE_NAME, GROUP_CONCAT(COLUMN_NAME ORDER BY ORDINAL_POSITION SEPARATOR ',') AS cols
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL
       GROUP BY TABLE_NAME, CONSTRAINT_NAME`
    );
    const actualFks = new Set(
      fkRows.map((r) => `${String(r.TABLE_NAME).toLowerCase()}.${String(r.cols).toLowerCase()}`)
    );
    for (const [tblName, spec] of schema.tables.entries()) {
      if (!actualTables.has(tblName)) continue;
      for (const fkCols of spec.fks) {
        if (!actualFks.has(`${tblName}.${fkCols}`)) {
          report.missing_foreign_keys.push(`${tblName}(${fkCols})`);
        }
      }
    }

    // 5. Inspect actual triggers
    const [trgRows] = await conn.query(
      "SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()"
    );
    const actualTriggers = new Set(trgRows.map((r) => String(r.TRIGGER_NAME).toLowerCase()));
    for (const trg of schema.triggers) {
      if (!actualTriggers.has(trg)) report.missing_triggers.push(trg);
    }

    const totalFailures =
      report.static_errors.length +
      report.pending_migrations.length +
      report.checksum_drift.length +
      report.missing_tables.length +
      report.missing_columns.length +
      report.nullability_mismatches.length +
      report.missing_views.length +
      report.missing_triggers.length +
      report.missing_indexes.length +
      report.missing_foreign_keys.length;

    report.status = totalFailures === 0 ? "PASS" : "FAILED";
    writeReport(report);

    console.log(
      `[SCHEMA VERIFY] status=${report.status} current=v${report.current_version} expected=v${expectedVersion} tables=${actualTables.size} views=${actualViews.size} triggers=${actualTriggers.size}`
    );
    if (report.extra_tables.length > 0) {
      console.log(`  [INFO] Extra non-migration tables: ${report.extra_tables.join(", ")}`);
    }
    if (totalFailures > 0) {
      const details = [
        ["static_errors", report.static_errors],
        ["pending_migrations", report.pending_migrations],
        ["checksum_drift", report.checksum_drift],
        ["missing_tables", report.missing_tables],
        ["missing_columns", report.missing_columns],
        ["nullability_mismatches", report.nullability_mismatches],
        ["missing_views", report.missing_views],
        ["missing_triggers", report.missing_triggers],
        ["missing_indexes", report.missing_indexes],
        ["missing_foreign_keys", report.missing_foreign_keys],
      ]
        .filter(([, arr]) => arr.length > 0)
        .map(([k, arr]) => `${k}: ${arr.join(", ")}`)
        .join("\n  - ");
      console.error("[SCHEMA VERIFY FAILED]\n  - " + details);
      process.exit(1);
    }
    console.log("[SCHEMA VERIFY] PASS — live database matches expected application schema.");
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`[SCHEMA VERIFY ERROR] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
