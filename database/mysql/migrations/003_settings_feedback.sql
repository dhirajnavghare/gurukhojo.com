-- ============================================================================
-- Migration 003: Platform Settings & Feedback Management
-- Deploy-time migration only — do not run at app startup.
-- ============================================================================

CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key   VARCHAR(80)  NOT NULL,
  setting_value JSON         NOT NULL,
  description   VARCHAR(255) NULL,
  updated_by    CHAR(36)     NULL,
  updated_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (setting_key),
  CONSTRAINT fk_ps_updater FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS feedback_items (
  id          CHAR(36)     NOT NULL,
  user_id     CHAR(36)     NULL,
  user_role   ENUM('STUDENT','TUTOR','AGENCY_ADMIN','STAFF','MAIN_ADMIN') NOT NULL DEFAULT 'STUDENT',
  category    VARCHAR(60)  NOT NULL,
  message     TEXT         NOT NULL,
  status      ENUM('OPEN','REVIEWED','RESOLVED') NOT NULL DEFAULT 'OPEN',
  admin_reply TEXT         NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_fb_status (status),
  CONSTRAINT fk_fb_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS staff_permissions (
  id         CHAR(36)    NOT NULL,
  user_id    CHAR(36)    NOT NULL,
  module_key VARCHAR(60) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_staff_perm (user_id, module_key),
  CONSTRAINT fk_sp_perm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS privacy_requests (
  id           CHAR(36)    NOT NULL,
  user_id      CHAR(36)    NULL,
  request_type ENUM('ACCESS','ERASURE','GRIEVANCE') NOT NULL,
  details      TEXT        NULL,
  status       ENUM('OPEN','IN_PROGRESS','COMPLETED','REJECTED') NOT NULL DEFAULT 'OPEN',
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_pr_type_status (request_type, status),
  CONSTRAINT fk_pr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO platform_settings (setting_key, setting_value, description) VALUES
  ('lead_response_window_minutes', '30', 'Minutes a tutor has to accept or reject an assigned lead'),
  ('lead_escalation_hours', '4', 'Hours without acceptance before escalating to Main Admin'),
  ('lead_stale_accepted_hours', '72', 'Hours an accepted lead can sit idle before flagging'),
  ('lead_expiry_hours', '24', 'Hours before closing an unmatched lead'),
  ('tutor_cooldown_hourly_max', '3', 'Max leads offered to a tutor per 60-minute window'),
  ('tutor_cooldown_daily_max', '20', 'Max leads offered to a tutor per calendar day (IST)'),
  ('tutor_inactivity_days', '90', 'Days without login before setting is_inactive = 1'),
  ('tutor_busy_max_hours', '24', 'Hours before busy_expiry clears BUSY back to AVAILABLE'),
  ('ocr_min_confidence', '90', 'Minimum OCR confidence % before routing to manual redaction'),
  ('otp_hourly_limit', '5', 'Max OTP requests per mobile per hour'),
  ('lead_submit_hourly_limit', '3', 'Max lead submissions per mobile per hour');
