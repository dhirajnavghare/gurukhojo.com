-- ============================================================================
-- Migration 016: Second Audit Remediation (Non-Destructive)
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Compatible with MySQL 8.0 and MariaDB 10.6+.
--   1. Widen leads.close_reason from VARCHAR(100) to VARCHAR(500) to match API
--      validation and avoid ER_DATA_TOO_LONG in strict SQL mode.
--   2. Add leads.reopened_at so reopened leads get a fresh 90-min SLA window
--      computed via COALESCE(reopened_at, created_at) without dropping the
--      existing generated sla_expires_at column.
--   3. Add leads.escalated_at so 4-hour escalation tracking cannot be spoofed
--      by '[ESCALATED]' text inside admin_notes.
-- ============================================================================

ALTER TABLE leads
  MODIFY COLUMN close_reason VARCHAR(500) NULL;

ALTER TABLE leads
  ADD COLUMN reopened_at DATETIME(3) NULL AFTER closed_at,
  ADD COLUMN escalated_at DATETIME(3) NULL AFTER stale_flagged_at;

CREATE INDEX idx_leads_escalated_at
  ON leads (escalated_at);
