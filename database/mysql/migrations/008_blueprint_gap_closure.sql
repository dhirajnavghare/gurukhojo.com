-- ============================================================================
-- Migration 008: Blueprint Gap Closure (Agency Tutor Limit & Subject Doc Map)
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Strictly additive & backward-compatible with MySQL 8.0 / MariaDB 10.6+.
-- ============================================================================

ALTER TABLE agency_profiles
  ADD COLUMN tutor_limit INT NOT NULL DEFAULT 20 AFTER staff_limit;

ALTER TABLE tutor_documents
  ADD COLUMN subject_id CHAR(36) NULL AFTER doc_type,
  ADD INDEX idx_td_tutor_subject (tutor_id, subject_id),
  ADD CONSTRAINT fk_td_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL;
