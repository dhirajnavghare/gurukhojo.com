-- ============================================================================
-- Migration 018: Query Performance Indexes (Strictly Additive / Non-Destructive)
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Compatible with MySQL 8.0 and MariaDB 10.6+.
-- Covers hot lookup, escalation, cleanup, and rate-limit queries identified in
-- the application remediation & performance audit.
-- ============================================================================

CREATE INDEX idx_sp_module_key
  ON staff_permissions (module_key);

CREATE INDEX idx_audit_action_created
  ON audit_logs (action, created_at);

CREATE INDEX idx_audit_action_ip_created
  ON audit_logs (action, ip_address, created_at);

CREATE INDEX idx_otp_chan_dest_created
  ON otp_verifications (channel, destination, created_at);

CREATE INDEX idx_otp_created_at
  ON otp_verifications (created_at);

CREATE INDEX idx_le_event_type_lead
  ON lead_events (event_type, lead_id, actor_id);

CREATE INDEX idx_pcr_status_created
  ON profile_change_requests (status, created_at);

CREATE INDEX idx_pcr_tutor_field_status
  ON profile_change_requests (tutor_id, field_name, status, reviewed_at);

CREATE INDEX idx_sar_status_created
  ON subject_addition_requests (status, created_at);

CREATE INDEX idx_feedback_created_at
  ON feedback_items (created_at);

CREATE INDEX idx_notif_user_created
  ON notifications (user_id, created_at);

CREATE INDEX idx_leads_agency_status
  ON leads (assigned_to_agency_id, status, agency_routed_at);
