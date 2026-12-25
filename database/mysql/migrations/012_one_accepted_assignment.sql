-- ============================================================================
-- Migration 012: Second-layer unique guard for single ACCEPTED assignment
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Mirrors Postgres partial unique index `WHERE status = 'ACCEPTED'` (§11.4.2).
-- Compatible with MySQL 8.0 / MariaDB 10.6+.
-- ============================================================================

ALTER TABLE lead_assignments
  ADD COLUMN accepted_lead_id CHAR(36) NULL DEFAULT NULL AFTER active_assigned_lead_id,
  ADD UNIQUE KEY uq_lead_single_accepted (accepted_lead_id);

UPDATE lead_assignments
SET accepted_lead_id = lead_id
WHERE status = 'ACCEPTED' AND accepted_lead_id IS NULL;

DELIMITER $$

DROP TRIGGER IF EXISTS trg_la_before_insert$$
CREATE TRIGGER trg_la_before_insert
BEFORE INSERT ON lead_assignments
FOR EACH ROW
BEGIN
  SET NEW.active_assigned_lead_id = IF(NEW.status = 'ASSIGNED', NEW.lead_id, NULL);
  SET NEW.accepted_lead_id = IF(NEW.status = 'ACCEPTED', NEW.lead_id, NULL);
END$$

DROP TRIGGER IF EXISTS trg_la_before_update$$
CREATE TRIGGER trg_la_before_update
BEFORE UPDATE ON lead_assignments
FOR EACH ROW
BEGIN
  SET NEW.active_assigned_lead_id = IF(NEW.status = 'ASSIGNED', NEW.lead_id, NULL);
  SET NEW.accepted_lead_id = IF(NEW.status = 'ACCEPTED', NEW.lead_id, NULL);
END$$

DELIMITER ;
