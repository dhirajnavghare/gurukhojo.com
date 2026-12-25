-- ============================================================================
-- Migration 014: Composite Index for Granular Busy Schedule (§17.4)
-- Supports the Stage 1 SQL NOT EXISTS overlap subquery in lead-engine.ts.
-- Compatible with MySQL 8.0 / MariaDB 10.6+.
-- ============================================================================

CREATE INDEX idx_tbs_tutor_day
  ON tutor_busy_slots (tutor_id, day_of_week);
