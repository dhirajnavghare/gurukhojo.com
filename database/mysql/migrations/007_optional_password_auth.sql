-- ============================================================================
-- Migration 007: Optional scrypt Password Authentication & Recovery Tokens
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Strictly additive & backward-compatible with MySQL 8.0 / MariaDB 10.6+.
-- Preserves passwordless OTP auth as the default (auth_password_enabled=false).
-- ============================================================================

-- `users.password_hash` (TEXT NULL) already exists from Migration 001.
-- Add only `password_updated_at` alongside the recovery token table.
ALTER TABLE users
  ADD COLUMN password_updated_at DATETIME(3) NULL AFTER password_hash;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id         CHAR(36)    NOT NULL,
  user_id    CHAR(36)    NOT NULL,
  token_hash CHAR(64)    NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  used_at    DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_prt_token_hash (token_hash),
  INDEX idx_prt_user_expires (user_id, expires_at),
  CONSTRAINT fk_prt_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO platform_settings (setting_key, setting_value, description) VALUES
  ('auth_password_enabled', 'false', 'Enable optional scrypt password login & email reset alongside OTP');
