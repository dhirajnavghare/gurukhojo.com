import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  detectDestructiveStatements,
  findMissingTablesInCode,
  listMigrations,
  parseExpectedSchema,
  splitSqlStatements,
  validateMigrationSequence,
} from "./migration-utils.mjs";

test("Migration sequence is valid, ordered, unique, and non-destructive", () => {
  const migrations = listMigrations({ includeSeed: false });
  assert.ok(migrations.length >= 14, `Expected >=14 migrations (001, 003..015), got ${migrations.length}`);
  assert.deepEqual(validateMigrationSequence(migrations), []);
  for (const m of migrations) {
    assert.deepEqual(
      detectDestructiveStatements(m.content),
      [],
      `Unexpected destructive SQL in ${m.filename}`
    );
  }
});

test("Sequence validator catches duplicate prefixes, out-of-order, and invalid names", () => {
  const dup = validateMigrationSequence([
    { version: "007", filename: "007_a.sql" },
    { version: "007", filename: "007_b.sql" },
  ]);
  assert.equal(dup.some((e) => e.includes("Duplicate")), true);

  const badOrder = validateMigrationSequence([
    { version: "008", filename: "008_b.sql" },
    { version: "006", filename: "006_a.sql" },
  ]);
  assert.equal(badOrder.some((e) => e.includes("Out-of-order")), true);

  const badName = validateMigrationSequence([{ version: "foo", filename: "foo_bad.sql" }]);
  assert.equal(badName.length > 0, true);
});

test("Destructive SQL detector blocks DROP TABLE, DROP COLUMN, TRUNCATE, and unscoped DELETE", () => {
  assert.equal(detectDestructiveStatements("DROP TABLE users;").length > 0, true);
  assert.equal(detectDestructiveStatements("ALTER TABLE users DROP COLUMN email;").length > 0, true);
  assert.equal(detectDestructiveStatements("TRUNCATE TABLE sessions;").length > 0, true);
  assert.equal(detectDestructiveStatements("DELETE FROM users;").length > 0, true);
  assert.equal(detectDestructiveStatements("DELETE FROM `users` WHERE 1=1;").length > 0, true);
  assert.equal(detectDestructiveStatements("DROP VIEW v_matchable_tutors;").length > 0, true);
  assert.equal(detectDestructiveStatements("DROP INDEX idx_users_email ON users;").length > 0, true);
  assert.equal(detectDestructiveStatements("ALTER TABLE tutor_profiles DROP FOREIGN KEY fk_tp_user;").length > 0, true);
  // Safe additive SQL passes
  assert.equal(
    detectDestructiveStatements("ALTER TABLE users ADD COLUMN note VARCHAR(50) NULL;").length,
    0
  );
  // Scoped DELETE with WHERE is not flagged as unscoped DELETE
  assert.equal(
    detectDestructiveStatements("DELETE FROM sessions WHERE expires_at < NOW();").length,
    0
  );
});

test("Schema manifest captures all tables, altered columns, nullability, views, triggers, and code references", () => {
  const migrations = listMigrations({ includeSeed: false });
  const schema = parseExpectedSchema(migrations);

  assert.equal(schema.tables.has("users"), true);
  assert.equal(schema.tables.has("password_reset_tokens"), true);
  assert.equal(schema.tables.has("platform_settings"), true);
  assert.equal(schema.views.has("v_matchable_tutors"), true);
  assert.equal(schema.views.has("v_lead_candidate_tutors"), true);
  assert.equal(schema.triggers.has("trg_audit_no_delete"), true);
  assert.equal(schema.triggers.has("trg_la_before_insert"), true);

  // Migration 006 made users.mobile, otp_verifications.mobile, student_requirements.contact_mobile nullable
  assert.equal(schema.tables.get("users").columns.get("mobile").nullable, true);
  assert.equal(schema.tables.get("users").columns.get("email_verified").nullable, false);
  assert.equal(schema.tables.get("otp_verifications").columns.get("mobile").nullable, true);
  assert.equal(schema.tables.get("otp_verifications").columns.get("destination").nullable, true);
  assert.equal(schema.tables.get("student_requirements").columns.get("contact_mobile").nullable, true);
  assert.equal(schema.tables.get("student_requirements").columns.get("contact_email").nullable, true);

  // Migration 007 reuses users.password_hash (from 001) and adds password_updated_at
  assert.deepEqual(schema.duplicateColumns, []);
  assert.equal(schema.tables.get("users").columns.get("password_hash").nullable, true);
  assert.equal(schema.tables.get("users").columns.get("password_updated_at").nullable, true);
  // Migration 008 adds agency tutor_limit and tutor_documents.subject_id
  assert.equal(schema.tables.get("agency_profiles").columns.get("tutor_limit").nullable, false);
  assert.equal(schema.tables.get("tutor_documents").columns.get("subject_id").nullable, true);
  // Migration 009 allows NULL created_by on system-seeded cities & areas
  assert.equal(schema.tables.get("cities").columns.get("created_by").nullable, true);
  assert.equal(schema.tables.get("areas").columns.get("created_by").nullable, true);
  // Migration 010 tracks one-time reference seeds
  assert.equal(schema.tables.has("schema_seeds"), true);
  // Migration 011 adds tutor complaint response columns
  assert.equal(schema.tables.get("complaints").columns.get("tutor_response").nullable, true);
  assert.equal(schema.tables.get("complaints").columns.get("tutor_responded_at").nullable, true);
  // Migration 012 enforces single ACCEPTED assignment per lead
  assert.equal(schema.tables.get("lead_assignments").columns.get("accepted_lead_id").nullable, true);
  assert.equal(schema.tables.get("lead_assignments").indexes.has("uq_lead_single_accepted"), true);
  // Migration 013 reserves §16.6 tutor rating data model (post-MVP)
  assert.equal(schema.tables.has("tutor_ratings"), true);
  assert.equal(schema.tables.get("tutor_ratings").indexes.has("uq_tr_lead_student"), true);
  assert.equal(schema.tables.get("tutor_ratings").columns.has("teaching_clarity"), true);
  assert.equal(schema.tables.get("tutor_ratings").columns.has("punctuality"), true);
  assert.equal(schema.tables.get("tutor_ratings").columns.has("communication"), true);
  assert.equal(schema.tables.get("tutor_ratings").columns.has("overall_satisfaction"), true);
  assert.equal(schema.tables.get("tutor_metrics").columns.get("avg_rating").nullable, true);
  assert.equal(schema.tables.get("tutor_metrics").columns.has("rating_count"), true);
  // Migration 014 adds composite index (tutor_id, day_of_week) for §17.4 NOT EXISTS check
  assert.equal(schema.tables.get("tutor_busy_slots").indexes.has("idx_tbs_tutor_day"), true);
  // Migration 015 adds email/session indexes + single-city UPDATE trigger hardening
  assert.equal(schema.tables.get("users").indexes.has("idx_users_email"), true);
  assert.equal(schema.tables.get("student_requirements").indexes.has("idx_sr_email_created"), true);
  assert.equal(schema.tables.get("sessions").indexes.has("uq_sessions_token_hash"), true);
  assert.equal(schema.triggers.has("trg_tsa_before_update"), true);
  // Generated columns with `IS NOT NULL` inside AS(...) remain nullable
  assert.equal(schema.tables.get("users").columns.get("active_mobile").nullable, true);
  assert.equal(schema.tables.get("users").columns.get("active_email").nullable, true);

  // Code SQL cross-check has zero missing tables
  assert.deepEqual(findMissingTablesInCode(schema), []);

  // Critical ENUM regression guard: tutor_profiles.class_type is ('SINGLE','GROUP')
  const profileRoute = fs.readFileSync(
    path.resolve(process.cwd(), "src/app/api/v1/tutor/profile/route.ts"),
    "utf8"
  );
  assert.equal(profileRoute.includes('"ONE_ON_ONE"'), false);
  assert.match(profileRoute, /\["SINGLE", "GROUP"\]/);
});

test("Production reference seed is strictly idempotent and contains zero fake accounts or tutors", () => {
  const seedPath = path.resolve(process.cwd(), "database/mysql/seeds/reference_data.sql");
  assert.equal(fs.existsSync(seedPath), true, "Expected database/mysql/seeds/reference_data.sql");
  const sql = fs.readFileSync(seedPath, "utf8");

  assert.deepEqual(detectDestructiveStatements(sql), []);
  assert.equal(sql.includes("9800000001"), false, "Must never seed fake MAIN_ADMIN mobile");
  assert.equal(sql.includes("admin@gurukhojo.com"), false, "Must never seed fake MAIN_ADMIN email");
  assert.equal(sql.includes("9823010001"), false, "Must never seed fake tutor mobile");
  assert.equal(sql.includes("Priya Sharma"), false, "Must never seed fake tutor Priya Sharma");

  const stmts = splitSqlStatements(sql);
  assert.ok(stmts.length >= 6, "Expected SET NAMES + reference table seed statements");
  const allowedTables = new Set([
    "cities",
    "areas",
    "subject_categories",
    "boards",
    "levels",
    "subjects",
  ]);
  for (const stmt of stmts) {
    if (/^SET\s+NAMES\s+utf8mb4$/i.test(stmt)) continue;
    const insertIgnore = stmt.match(/^INSERT\s+IGNORE\s+INTO\s+`?([a-z_][a-z0-9_]*)`?/i);
    const insertNotExists = stmt.match(
      /^INSERT\s+INTO\s+`?([a-z_][a-z0-9_]*)`?[\s\S]*\bSELECT\b[\s\S]*\bNOT\s+EXISTS\b/i
    );
    const match = insertIgnore || insertNotExists;
    assert.ok(match, `Non-idempotent statement: ${stmt.slice(0, 80)}`);
    assert.equal(
      allowedTables.has(match[1].toLowerCase()),
      true,
      `Forbidden non-reference table in reference seed: ${match[1]}`
    );
  }
});
