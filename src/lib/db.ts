import mysqlCallback from "mysql2";
import type mysql from "mysql2/promise";
import crypto from "crypto";
import fs from "node:fs";

declare global {
  var __gkMysqlPool: mysql.Pool | undefined;
}

export function isMysqlConfigured(): boolean {
  return Boolean(
    process.env.MYSQL_HOST &&
      process.env.MYSQL_USER &&
      process.env.MYSQL_DATABASE
  );
}

/**
 * Shared MySQL connection pool for Next.js API Route Handlers (Hostinger MySQL).
 * Parses DATETIME values as UTC (`timezone: "Z"`) to match Hostinger / MySQL 8
 * UTC clocks without the 5h30m mysql2 client-side skew; IST day boundaries use
 * `DATE(DATE_ADD(UTC_TIMESTAMP(), INTERVAL 330 MINUTE))` explicitly in SQL.
 */
export function getMysqlPool(): mysql.Pool | null {
  if (!isMysqlConfigured()) return null;

  if (!global.__gkMysqlPool) {
    const sslFlag = (process.env.MYSQL_SSL || "").trim().toLowerCase();
    const sslEnabled = sslFlag === "true" || sslFlag === "1" || sslFlag === "yes";
    const apkFlag = (process.env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL || "").trim().toLowerCase();
    const allowPublicKeyRetrieval = apkFlag === "true" || apkFlag === "1" || apkFlag === "yes";

    const rawPort = Number(process.env.MYSQL_PORT || 3306);
    const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : 3306;
    const rawPoolLimit = Number(process.env.MYSQL_POOL_LIMIT || 5);
    const connectionLimit =
      Number.isInteger(rawPoolLimit) && rawPoolLimit > 0 && rawPoolLimit <= 50 ? rawPoolLimit : 5;

    const sslCaPath = (process.env.MYSQL_SSL_CA || "").trim();
    const sslOption = sslEnabled
      ? sslCaPath
        ? { rejectUnauthorized: true, ca: fs.readFileSync(/* turbopackIgnore: true */ sslCaPath, "utf8") }
        : { rejectUnauthorized: true }
      : null;

    // Use callback pool event hook so SET time_zone runs cleanly on the underlying
    // raw mysql2 PoolConnection (mysql2/promise forwards the non-promise connection).
    const corePool = mysqlCallback.createPool({
      host: process.env.MYSQL_HOST,
      port,
      user: process.env.MYSQL_USER,
      password: process.env.MYSQL_PASSWORD || "",
      database: process.env.MYSQL_DATABASE,
      waitForConnections: true,
      connectionLimit,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 0,
      connectTimeout: 10000,
      timezone: "Z",
      charset: "utf8mb4",
      multipleStatements: false,
      ...(sslOption ? { ssl: sslOption } : {}),
      ...(allowPublicKeyRetrieval ? { allowPublicKeyRetrieval: true } : {}),
    });

    corePool.on("connection", (conn) => {
      conn.query("SET time_zone = '+00:00'", () => {});
    });

    global.__gkMysqlPool = corePool.promise();
  }

  return global.__gkMysqlPool;
}

/** Generate a time-ordered UUID v7 string (Blueprint §2.1). */
export function uuidv7(): string {
  const bytes = crypto.randomBytes(16);
  const ts = BigInt(Date.now());
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant 10
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
