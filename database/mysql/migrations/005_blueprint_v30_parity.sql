-- ============================================================================
-- Migration 005: Blueprint v30 Full Parity (Hostinger MySQL 8.0 / MariaDB)
-- Deploy-time migration only — do NOT execute at runtime or request time.
-- Strictly additive (no destructive changes to existing tables or data).
-- Uses MySQL 8.0-compatible syntax (no ADD COLUMN IF NOT EXISTS).
-- ============================================================================

ALTER TABLE complaints
  ADD COLUMN category VARCHAR(60) NULL,
  ADD COLUMN is_verified TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN resolution_note TEXT NULL,
  ADD COLUMN updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  ADD INDEX idx_cmp_tutor_verified (against_tutor_id, is_verified, created_at);

ALTER TABLE student_blacklist
  ADD COLUMN is_permanent TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN expires_at DATETIME(3) NULL;

ALTER TABLE leads
  ADD COLUMN processing_lock CHAR(36) NULL,
  ADD COLUMN expiry_at DATETIME(3) NULL,
  ADD COLUMN assigned_at DATETIME(3) NULL,
  ADD COLUMN accepted_at DATETIME(3) NULL,
  ADD COLUMN converted_at DATETIME(3) NULL,
  ADD COLUMN closed_at DATETIME(3) NULL,
  ADD INDEX idx_leads_expiry (status, expiry_at),
  ADD INDEX idx_leads_sla (status, sla_expires_at);

ALTER TABLE student_requirements
  ADD COLUMN is_duplicate TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN pincode VARCHAR(10) NULL,
  ADD COLUMN latitude DECIMAL(10,7) NULL,
  ADD COLUMN longitude DECIMAL(10,7) NULL,
  ADD INDEX idx_sr_mobile_subject_created (contact_mobile, subject_id, created_at);

ALTER TABLE abuse_flags
  ADD COLUMN entity_value VARCHAR(255) NULL,
  ADD COLUMN flag_count INT NOT NULL DEFAULT 1,
  ADD COLUMN is_blocked TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN blocked_at DATETIME(3) NULL,
  ADD UNIQUE KEY uq_abuse_type_value (entity_type, entity_value);

ALTER TABLE notification_deliveries
  ADD COLUMN next_retry_at DATETIME(3) NULL,
  ADD COLUMN provider_ref VARCHAR(120) NULL,
  ADD COLUMN error_message TEXT NULL,
  ADD INDEX idx_nd_retry (status, next_retry_at);

-- Replaces Redis 48-hour setup link token storage on Hostinger shared hosting (§13.8)
ALTER TABLE agency_profiles
  ADD COLUMN setup_token_hash VARCHAR(64) NULL,
  ADD COLUMN setup_expires_at DATETIME(3) NULL;

-- Track lock timestamp cleanly for 10-minute redaction inactivity timeout (§8.2)
ALTER TABLE tutor_documents
  ADD COLUMN redaction_locked_at DATETIME(3) NULL;

-- Helper view matching Blueprint §18.10 v_lead_candidate_tutors
CREATE OR REPLACE VIEW v_lead_candidate_tutors AS
SELECT
  mt.tutor_id,
  mt.user_id,
  mt.agency_id,
  mt.city_id,
  mt.teaching_mode,
  mt.direct_access,
  mt.response_rate,
  mt.acceptance_rate,
  mt.profile_completeness,
  mt.consecutive_ignores,
  mt.penalty_expires_at,
  mt.lead_count_window,
  mt.lead_count_today,
  mt.last_round_robin_at,
  mt.response_penalty_active,
  ts.subject_id,
  ts.level_id,
  tsa.area_id,
  tsa.pincode,
  a.latitude,
  a.longitude
FROM v_matchable_tutors mt
JOIN tutor_subjects ts ON ts.tutor_id = mt.tutor_id
JOIN tutor_service_areas tsa ON tsa.tutor_id = mt.tutor_id
JOIN areas a ON a.id = tsa.area_id
WHERE a.is_active = 1;

-- Phase 2/3 monetisation schema stubs (§18.9) — NO payment logic enabled in MVP
CREATE TABLE IF NOT EXISTS subscriptions (
  id         CHAR(36)    NOT NULL,
  tutor_id   CHAR(36)    NOT NULL,
  plan       VARCHAR(60) NOT NULL,
  status     ENUM('ACTIVE','PAST_DUE','CANCELLED','EXPIRED') NOT NULL DEFAULT 'ACTIVE',
  expires_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_sub_tutor (tutor_id),
  CONSTRAINT fk_sub_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_credits (
  id              CHAR(36)    NOT NULL,
  tutor_id        CHAR(36)    NOT NULL,
  balance         INT         NOT NULL DEFAULT 0,
  last_topped_up_at DATETIME(3) NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_lc_tutor (tutor_id),
  CONSTRAINT fk_lc_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id                CHAR(36)      NOT NULL,
  entity_id         CHAR(36)      NOT NULL,
  entity_type       ENUM('TUTOR','AGENCY','STUDENT') NOT NULL,
  amount            DECIMAL(10,2) NOT NULL,
  currency          CHAR(3)       NOT NULL DEFAULT 'INR',
  status            ENUM('DRAFT','ISSUED','PAID','VOID') NOT NULL DEFAULT 'DRAFT',
  razorpay_order_id VARCHAR(120)  NULL,
  created_at        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_inv_entity (entity_type, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default operational thresholds in platform_settings (idempotent INSERT IGNORE)
INSERT IGNORE INTO platform_settings (setting_key, setting_value, description) VALUES
  ('match_radius_km', '5', 'Great-circle hard-filter radius in kilometres (§11.3)'),
  ('complaint_suspension_threshold', '3', 'Verified complaints threshold for automatic tutor suspension (§14.3)'),
  ('student_pii_retention_months', '12', 'Months after lead closure before anonymising student PII (§16.3)'),
  ('audit_log_retention_months', '12', 'Active audit log retention period before cold-storage archival (§16.2)');
