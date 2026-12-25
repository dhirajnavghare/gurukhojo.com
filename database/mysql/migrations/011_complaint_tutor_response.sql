-- ============================================================================
-- Migration 011: Add tutor response columns on complaints (Blueprint §5 Row 11)
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Strictly additive & backward-compatible with MySQL 8.0 / MariaDB 10.6+.
-- ============================================================================

ALTER TABLE complaints
  ADD COLUMN tutor_response TEXT NULL AFTER description,
  ADD COLUMN tutor_responded_at DATETIME(3) NULL AFTER tutor_response;
