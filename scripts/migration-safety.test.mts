import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  detectDestructiveStatements,
  findMissingTablesInCode,
  listMigrations,
  parseExpectedSchema,
  validateMigrationSequence,
} from "./migration-utils.mjs";

test("Migration sequence is valid, ordered, unique, and non-destructive", () => {
  const migrations = listMigrations({ includeSeed: false });
  assert.ok(migrations.length >= 6, "Expected migrations 001, 003, 004, 005, 006, 007");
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
