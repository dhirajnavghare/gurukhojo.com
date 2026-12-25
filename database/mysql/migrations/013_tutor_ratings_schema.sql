-- ============================================================================
-- Migration 013: Future Enhancement Schema Reservation — Tutor Ratings (§16.6)
-- Purely additive, zero v1 UI/API/ranking impact.
-- Students may rate tutors once per completed demo lead across 4 dimensions:
--   teaching_clarity, punctuality, communication, overall_satisfaction.
-- Ranking integration (v2) applies only once rating_count >= 3.
-- Compatible with MySQL 8.0 / MariaDB 10.6+.
-- ============================================================================

CREATE TABLE IF NOT EXISTS tutor_ratings (
  id                   CHAR(36)         NOT NULL,
  lead_id              CHAR(36)         NOT NULL,
  tutor_id             CHAR(36)         NOT NULL,
  student_user_id      CHAR(36)         NOT NULL,
  teaching_clarity     TINYINT UNSIGNED NOT NULL,
  punctuality          TINYINT UNSIGNED NOT NULL,
  communication        TINYINT UNSIGNED NOT NULL,
  overall_satisfaction TINYINT UNSIGNED NOT NULL,
  comment              VARCHAR(500)     NULL,
  created_at           DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_tr_lead_student (lead_id, student_user_id),
  KEY idx_tr_tutor (tutor_id),
  CONSTRAINT fk_tr_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_tr_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_tr_student FOREIGN KEY (student_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT chk_tr_clarity CHECK (teaching_clarity BETWEEN 1 AND 5),
  CONSTRAINT chk_tr_punctuality CHECK (punctuality BETWEEN 1 AND 5),
  CONSTRAINT chk_tr_communication CHECK (communication BETWEEN 1 AND 5),
  CONSTRAINT chk_tr_overall CHECK (overall_satisfaction BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE tutor_metrics
  ADD COLUMN avg_rating DECIMAL(3,2) NULL DEFAULT NULL AFTER leads_accepted_90d,
  ADD COLUMN rating_count INT NOT NULL DEFAULT 0 AFTER avg_rating;
