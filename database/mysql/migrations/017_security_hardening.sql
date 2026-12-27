-- ============================================================================
-- Migration 017: Security Hardening (Strictly Additive / Non-Destructive)
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Compatible with MySQL 8.0 and MariaDB 10.6+.
--   1. Enforce uniqueness & index on agency_profiles.setup_token_hash
--      (multiple NULL values remain allowed in both MySQL 8.0 and MariaDB).
--   2. Mirror trg_prevent_self_complaint on BEFORE UPDATE so existing rows
--      cannot be mutated into self-complaints.
-- ============================================================================

CREATE UNIQUE INDEX uq_agency_setup_token_hash
  ON agency_profiles (setup_token_hash);

DELIMITER $$

DROP TRIGGER IF EXISTS trg_prevent_self_complaint_update$$
CREATE TRIGGER trg_prevent_self_complaint_update
BEFORE UPDATE ON complaints
FOR EACH ROW
BEGIN
  DECLARE tutor_uid CHAR(36);
  SELECT user_id INTO tutor_uid FROM tutor_profiles WHERE id = NEW.against_tutor_id LIMIT 1;
  IF tutor_uid = NEW.filed_by THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A tutor cannot file a complaint against themselves.';
  END IF;
END$$

DELIMITER ;
