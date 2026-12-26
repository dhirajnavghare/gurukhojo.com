-- ============================================================================
-- Migration 015: Performance Indexes, Uniqueness & Trigger Hardening
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Non-destructive forward migration compatible with MySQL 8.0 / MariaDB 10.6+.
-- Runtime connections operate in UTC (timezone: 'Z') with explicit IST offsets
-- in SQL where calendar-day boundaries apply.
-- ============================================================================

CREATE INDEX idx_users_email
  ON users (email);

CREATE INDEX idx_sr_email_created
  ON student_requirements (contact_email, created_at);

CREATE UNIQUE INDEX uq_sessions_token_hash
  ON sessions (token_hash);

DELIMITER $$

DROP TRIGGER IF EXISTS trg_tsa_before_insert$$
CREATE TRIGGER trg_tsa_before_insert
BEFORE INSERT ON tutor_service_areas
FOR EACH ROW
BEGIN
  DECLARE v_count INT DEFAULT 0;
  DECLARE v_new_city CHAR(36);
  DECLARE v_existing_city CHAR(36);
  DECLARE v_pin VARCHAR(10);
  DECLARE v_lat DECIMAL(10,7);
  DECLARE v_lng DECIMAL(10,7);

  SELECT COUNT(*) INTO v_count FROM tutor_service_areas WHERE tutor_id = NEW.tutor_id;
  IF v_count >= 5 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'SERVICE_AREA_LIMIT_REACHED: max 5 areas per tutor';
  END IF;

  SELECT city_id, pincode, latitude, longitude
    INTO v_new_city, v_pin, v_lat, v_lng
  FROM areas WHERE id = NEW.area_id;

  IF v_new_city IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION_ERROR: referenced area not found';
  END IF;

  SELECT a.city_id INTO v_existing_city
  FROM tutor_service_areas tsa
  JOIN areas a ON a.id = tsa.area_id
  WHERE tsa.tutor_id = NEW.tutor_id
  LIMIT 1;

  IF v_existing_city IS NOT NULL AND v_existing_city <> v_new_city THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Single-city constraint violated';
  END IF;

  SET NEW.pincode = v_pin;
  SET NEW.latitude = v_lat;
  SET NEW.longitude = v_lng;
END$$

DROP TRIGGER IF EXISTS trg_tsa_before_update$$
CREATE TRIGGER trg_tsa_before_update
BEFORE UPDATE ON tutor_service_areas
FOR EACH ROW
BEGIN
  DECLARE v_new_city CHAR(36);
  DECLARE v_existing_city CHAR(36);
  DECLARE v_pin VARCHAR(10);
  DECLARE v_lat DECIMAL(10,7);
  DECLARE v_lng DECIMAL(10,7);

  SELECT city_id, pincode, latitude, longitude
    INTO v_new_city, v_pin, v_lat, v_lng
  FROM areas WHERE id = NEW.area_id;

  IF v_new_city IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION_ERROR: referenced area not found';
  END IF;

  SELECT a.city_id INTO v_existing_city
  FROM tutor_service_areas tsa
  JOIN areas a ON a.id = tsa.area_id
  WHERE tsa.tutor_id = NEW.tutor_id AND tsa.id <> NEW.id
  LIMIT 1;

  IF v_existing_city IS NOT NULL AND v_existing_city <> v_new_city THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Single-city constraint violated';
  END IF;

  SET NEW.pincode = v_pin;
  SET NEW.latitude = v_lat;
  SET NEW.longitude = v_lng;
END$$

DELIMITER ;
