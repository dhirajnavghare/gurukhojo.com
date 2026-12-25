-- ============================================================================
-- Migration 010: Track applied one-time reference seeds
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Strictly additive & backward-compatible with MySQL 8.0 / MariaDB 10.6+.
-- ============================================================================

CREATE TABLE IF NOT EXISTS schema_seeds (
  seed_key     VARCHAR(128) NOT NULL,
  checksum     CHAR(64)     NOT NULL,
  rows_applied INT          NOT NULL DEFAULT 0,
  applied_at   DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (seed_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
