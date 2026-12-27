/**
 * Shared zero-dependency MySQL migration parser, safety guard, and schema manifest extractor.
 * Used by scripts/migrate.mjs, scripts/schema-verify.mjs, and unit tests.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const MIGRATIONS_DIR = path.resolve(process.cwd(), "database/mysql/migrations");

export function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

export function stripTrailingComment(line) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let out = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if ((inSingle || inDouble) && ch === "\\") {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      out += ch;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      out += ch;
    } else if (!inSingle && !inDouble) {
      if (ch === "-" && line[i + 1] === "-" && (!line[i + 2] || /\s/.test(line[i + 2]))) {
        break;
      }
      if (ch === "#") {
        break;
      }
      if (ch === "/" && line[i + 1] === "*") {
        const end = line.indexOf("*/", i + 2);
        if (end !== -1) {
          out += " ";
          i = end + 1;
          continue;
        }
        break;
      }
      out += ch;
    } else {
      out += ch;
    }
  }
  return out;
}

export function splitSqlStatements(sql) {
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
    if (!codeOnly.trim()) continue;

    buffer += codeOnly + "\n";

    if (codeOnly.trim().endsWith(delimiter)) {
      const idx = buffer.lastIndexOf(delimiter);
      const stmt = buffer.slice(0, idx).trim();
      if (stmt) statements.push(stmt);
      buffer = "";
    }
  }

  if (buffer.trim()) statements.push(buffer.trim());
  return statements;
}

export function listMigrations({ includeSeed = false, dir = MIGRATIONS_DIR } = {}) {
  if (!fs.existsSync(dir)) {
    throw new Error(`Migrations directory not found: ${dir}`);
  }
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .filter((f) => includeSeed || f !== "002_seed_reference_data.sql")
    .sort()
    .map((filename) => {
      const fullPath = path.join(dir, filename);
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

/** Validate consistent numeric prefixes, ascending order, and zero duplicate versions. */
export function validateMigrationSequence(migrations) {
  const errors = [];
  const seen = new Map();
  let prevNum = -1;

  for (const m of migrations) {
    if (!/^\d{3,}$/.test(m.version)) {
      errors.push(`Invalid version prefix in ${m.filename} (expected e.g. 008_description.sql).`);
      continue;
    }
    if (seen.has(m.version)) {
      errors.push(`Duplicate migration version ${m.version}: ${seen.get(m.version)} and ${m.filename}.`);
    } else {
      seen.set(m.version, m.filename);
    }
    const num = Number(m.version);
    if (num < prevNum) {
      errors.push(`Out-of-order migration ${m.filename} (version ${m.version} precedes ${prevNum}).`);
    }
    prevNum = num;
  }
  return errors;
}

const DESTRUCTIVE_PATTERNS = [
  { name: "DROP TABLE", re: /\bDROP\s+TABLE\b/i },
  { name: "DROP DATABASE", re: /\bDROP\s+DATABASE\b/i },
  { name: "DROP VIEW", re: /\bDROP\s+VIEW\b/i },
  { name: "DROP INDEX", re: /\bDROP\s+INDEX\b/i },
  { name: "DROP FOREIGN KEY", re: /\bDROP\s+FOREIGN\s+KEY\b/i },
  { name: "DROP PRIMARY KEY", re: /\bDROP\s+PRIMARY\s+KEY\b/i },
  { name: "DROP EVENT", re: /\bDROP\s+EVENT\b/i },
  { name: "RENAME TABLE", re: /\bRENAME\s+TABLE\b/i },
  { name: "PRIVILEGE CHANGE", re: /\b(?:GRANT|REVOKE)\s+(?:ALL|SELECT|INSERT|UPDATE|DELETE|DROP|ALTER|TRIGGER|SUPER)\b/i },
  { name: "DROP COLUMN", re: /\bALTER\s+TABLE\b[\s\S]*\bDROP\s+(?:COLUMN\s+)?(?!INDEX\b|KEY\b|FOREIGN\s+KEY\b|PRIMARY\s+KEY\b|CONSTRAINT\b|CHECK\b|PARTITION\b)`?[a-z_][a-z0-9_]*`?/i },
  { name: "TRUNCATE", re: /\bTRUNCATE\s+(?:TABLE\s+)?`?[a-z_][a-z0-9_]*`?/i },
  { name: "UNSCOPED DELETE", re: /^\s*DELETE\s+FROM\s+`?[a-z_][a-z0-9_]*`?(?:\s+WHERE\s+1\s*=\s*1)?\s*$/i },
];

/**
 * Shared MySQL TLS & auth-plugin options across all deploy/migration scripts.
 * Accepts `true` / `1` / `yes` (case-insensitive) plus optional `MYSQL_SSL_CA` file path.
 */
export function buildMysqlSslConfig(env = process.env) {
  const sslFlag = (env.MYSQL_SSL || "").trim().toLowerCase();
  const sslEnabled = sslFlag === "true" || sslFlag === "1" || sslFlag === "yes";
  const apkFlag = (env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL || "").trim().toLowerCase();
  const allowPublicKeyRetrieval = apkFlag === "true" || apkFlag === "1" || apkFlag === "yes";
  const sslCaPath = (env.MYSQL_SSL_CA || "").trim();
  const opts = {};
  if (sslEnabled) {
    opts.ssl = sslCaPath
      ? { rejectUnauthorized: true, ca: fs.readFileSync(sslCaPath, "utf8") }
      : { rejectUnauthorized: true };
  }
  if (allowPublicKeyRetrieval) {
    opts.allowPublicKeyRetrieval = true;
  }
  return opts;
}

/** Detect destructive SQL operations inside migration statements. */
export function detectDestructiveStatements(sql) {
  const hits = [];
  for (const stmt of splitSqlStatements(sql)) {
    for (const pat of DESTRUCTIVE_PATTERNS) {
      if (pat.re.test(stmt)) {
        hits.push({
          type: pat.name,
          preview: stmt.replace(/\s+/g, " ").slice(0, 100),
        });
      }
    }
  }
  return hits;
}

/** Extract top-level comma-separated entries inside parentheses safely (respects nested parens). */
function splitTopLevelCommas(body) {
  const parts = [];
  let depth = 0;
  let inSingle = false;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "'" && body[i - 1] !== "\\") inSingle = !inSingle;
    if (inSingle) continue;
    if (ch === "(") depth += 1;
    else if (ch === ")") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = body.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

/**
 * Derive the expected schema manifest directly by parsing all schema migrations in order.
 * Tracks tables, columns (with nullability overrides), indexes, unique keys, FKs, views, triggers.
 */
export function parseExpectedSchema(migrations) {
  const tables = new Map(); // tableName -> { columns: Map<col, { nullable: boolean | null, def: string }>, indexes: Set<string>, fks: Set<string> }
  const views = new Set();
  const triggers = new Set();
  const duplicateColumns = [];

  const ensureTable = (name) => {
    const key = name.toLowerCase();
    if (!tables.has(key)) {
      tables.set(key, { columns: new Map(), indexes: new Set(), fks: new Set() });
    }
    return tables.get(key);
  };

  const parseNullability = (def) => {
    // Strip parenthesized expressions (e.g. GENERATED ALWAYS AS (IF(... IS NOT NULL, ...)))
    // so `IS NOT NULL` inside an expression never masquerades as a column constraint.
    let stripped = def;
    let prev;
    do {
      prev = stripped;
      stripped = stripped.replace(/\([^()]*\)/g, " ");
    } while (stripped !== prev);
    if (/\bNOT\s+NULL\b/i.test(stripped)) return false;
    if (/\bNULL\b/i.test(stripped)) return true;
    if (/\bGENERATED\s+ALWAYS\s+AS\b/i.test(stripped)) return true;
    return null;
  };

  for (const m of migrations) {
    for (const stmt of splitSqlStatements(m.content)) {
      // CREATE TABLE
      const ct = stmt.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([a-z_][a-z0-9_]*)`?\s*\(([\s\S]*)\)/i
      );
      if (ct) {
        const tbl = ensureTable(ct[1]);
        for (const item of splitTopLevelCommas(ct[2])) {
          if (/^PRIMARY\s+KEY\b/i.test(item)) continue;
          if (/^CONSTRAINT\b/i.test(item)) {
            const fk = item.match(/FOREIGN\s+KEY\s*\(([^)]+)\)/i);
            if (fk) tbl.fks.add(fk[1].replace(/[`\s]/g, "").toLowerCase());
            continue;
          }
          if (/^(?:UNIQUE\s+(?:KEY|INDEX)|KEY|INDEX)\s+`?([a-z_][a-z0-9_]*)`?/i.test(item)) {
            const idx = item.match(/^(?:UNIQUE\s+(?:KEY|INDEX)|KEY|INDEX)\s+`?([a-z_][a-z0-9_]*)`?/i);
            if (idx) tbl.indexes.add(idx[1].toLowerCase());
            continue;
          }
          if (/^FOREIGN\s+KEY\b/i.test(item)) continue;
          const colMatch = item.match(/^`?([a-z_][a-z0-9_]*)`?\s+([\s\S]+)$/i);
          if (colMatch) {
            const colName = colMatch[1].toLowerCase();
            tbl.columns.set(colName, {
              nullable: parseNullability(colMatch[2]),
              def: colMatch[2].replace(/\s+/g, " ").trim(),
            });
          }
        }
        continue;
      }

      // CREATE VIEW
      const cv = stmt.match(/CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+`?([a-z_][a-z0-9_]*)`?/i);
      if (cv) {
        views.add(cv[1].toLowerCase());
        continue;
      }

      // CREATE TRIGGER
      const ctr = stmt.match(/CREATE\s+TRIGGER\s+`?([a-z_][a-z0-9_]*)`?/i);
      if (ctr) {
        triggers.add(ctr[1].toLowerCase());
        continue;
      }

      // CREATE INDEX
      const ci = stmt.match(
        /CREATE\s+(?:UNIQUE\s+)?INDEX\s+`?([a-z_][a-z0-9_]*)`?\s+ON\s+`?([a-z_][a-z0-9_]*)`?/i
      );
      if (ci) {
        ensureTable(ci[2]).indexes.add(ci[1].toLowerCase());
        continue;
      }

      // ALTER TABLE
      const at = stmt.match(/ALTER\s+TABLE\s+`?([a-z_][a-z0-9_]*)`?\s+([\s\S]+)$/i);
      if (at) {
        const tblName = at[1].toLowerCase();
        const tbl = ensureTable(tblName);
        for (const clause of splitTopLevelCommas(at[2])) {
          const addCol = clause.match(/^ADD\s+(?:COLUMN\s+)?`?([a-z_][a-z0-9_]*)`?\s+([\s\S]+)$/i);
          if (addCol && !/^(INDEX|KEY|UNIQUE|CONSTRAINT|FOREIGN|PRIMARY)$/i.test(addCol[1])) {
            const colName = addCol[1].toLowerCase();
            if (tbl.columns.has(colName)) {
              duplicateColumns.push(`${m.filename}: ${tblName}.${colName} already exists`);
            }
            tbl.columns.set(colName, {
              nullable: parseNullability(addCol[2]),
              def: addCol[2].replace(/\s+/g, " ").trim(),
            });
            continue;
          }
          const modCol = clause.match(/^MODIFY\s+(?:COLUMN\s+)?`?([a-z_][a-z0-9_]*)`?\s+([\s\S]+)$/i);
          if (modCol) {
            tbl.columns.set(modCol[1].toLowerCase(), {
              nullable: parseNullability(modCol[2]),
              def: modCol[2].replace(/\s+/g, " ").trim(),
            });
            continue;
          }
          const addIdx = clause.match(/^ADD\s+(?:UNIQUE\s+)?(?:INDEX|KEY)\s+`?([a-z_][a-z0-9_]*)`?/i);
          if (addIdx) {
            tbl.indexes.add(addIdx[1].toLowerCase());
            continue;
          }
          const addFk = clause.match(/^ADD\s+CONSTRAINT\b[\s\S]*FOREIGN\s+KEY\s*\(([^)]+)\)/i);
          if (addFk) {
            tbl.fks.add(addFk[1].replace(/[`\s]/g, "").toLowerCase());
          }
        }
      }
    }
  }

  return { tables, views, triggers, duplicateColumns };
}

/** Find table names referenced in SQL inside `src/` that do not exist in migrations. */
export function findMissingTablesInCode(expectedSchema, srcDir = path.resolve(process.cwd(), "src")) {
  const known = new Set([...expectedSchema.tables.keys(), ...expectedSchema.views, "schema_migrations"]);
  const ignoreWords = new Set([
    "set", "values", "where", "select", "dual", "information_schema",
    "max_tutors", "full_name", "setting_value", "flag_count", "response_rate",
    "manual_redaction_required",
  ]);
  const missing = [];

  const walk = (dir) => {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...walk(p));
      else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
    }
    return out;
  };

  const domainSingles = new Set([
    "users", "leads", "areas", "cities", "boards", "levels",
    "subjects", "sessions", "invoices", "complaints", "notifications",
  ]);

  for (const file of walk(srcDir)) {
    const text = fs.readFileSync(file, "utf8");
    // Inspect SQL-looking template/quoted queries only
    for (const m of text.matchAll(/(?:FROM|JOIN|INTO|UPDATE)\s+`?([a-z_][a-z0-9_]*)`?(?=\s|\(|$|`|;|,)/g)) {
      const tbl = m[1].toLowerCase();
      if (ignoreWords.has(tbl)) continue;
      if (!tbl.includes("_") && !domainSingles.has(tbl)) continue;
      if (!known.has(tbl)) {
        missing.push({ table: tbl, file: path.relative(process.cwd(), file) });
      }
    }
  }
  return missing;
}

/** Load .env.local / .env automatically if variables are not already set. */
export function loadEnvFile(filename) {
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
