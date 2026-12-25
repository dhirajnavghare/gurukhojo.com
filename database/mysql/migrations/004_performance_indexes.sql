-- ============================================================================
-- Migration 004: Composite Performance Indexes (System Design Audit)
-- Deploy-time migration only — do not run at app startup or request time.
-- Eliminates full table scans on hot duplicate-guard, cron, and ranking queries.
-- ============================================================================

CREATE INDEX idx_sr_dup_guard
  ON student_requirements (contact_mobile, subject_id, area_id, created_at);

CREATE INDEX idx_sr_mobile_created
  ON student_requirements (contact_mobile, created_at);

CREATE INDEX idx_la_status_assigned
  ON lead_assignments (status, assigned_at);

CREATE INDEX idx_la_assigned_tutor
  ON lead_assignments (assigned_at, tutor_id);

CREATE INDEX idx_leads_status_created
  ON leads (status, created_at);

CREATE INDEX idx_leads_status_updated
  ON leads (status, updated_at);

CREATE INDEX idx_tp_busy_expiry
  ON tutor_profiles (availability_status, busy_since);

CREATE INDEX idx_tp_inactivity
  ON tutor_profiles (is_inactive, last_login_at);
