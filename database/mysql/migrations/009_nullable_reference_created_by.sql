-- ============================================================================
-- Migration 009: Allow NULL created_by on system-seeded cities & areas
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Enables idempotent reference data seeding without creating a fake MAIN_ADMIN.
-- Strictly additive & backward-compatible with MySQL 8.0 / MariaDB 10.6+.
-- ============================================================================

ALTER TABLE cities MODIFY COLUMN created_by CHAR(36) NULL;
ALTER TABLE areas MODIFY COLUMN created_by CHAR(36) NULL;
