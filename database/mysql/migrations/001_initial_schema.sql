-- ============================================================================
-- GuruKhojo — MySQL 8.0 / MariaDB 10.6+ Schema (Hostinger Web Hosting Edition)
-- Ported from gurukhojo-backend-v14 (Blueprint v30, 32 tables)
-- Charset: utf8mb4 / utf8mb4_unicode_ci · Engine: InnoDB
-- ============================================================================

SET NAMES utf8mb4;
SET time_zone = '+05:30'; -- IST (Asia/Kolkata) — critical for daily cap resets

-- ----------------------------------------------------------------------------
-- 1. Auth & Compliance Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id              CHAR(36)     NOT NULL, -- UUID v7 generated in app layer
  mobile          VARCHAR(15)  NOT NULL,
  mobile_verified TINYINT(1)   NOT NULL DEFAULT 0,
  role            ENUM('MAIN_ADMIN','STAFF','AGENCY_ADMIN','TUTOR','STUDENT') NOT NULL,
  account_status  ENUM('PENDING','UNDER_REVIEW','ACTIVE','WAITLIST','SUSPENDED','REJECTED','DELETED') NOT NULL DEFAULT 'PENDING',
  full_name       VARCHAR(120) NULL,
  email           VARCHAR(255) NULL,
  password_hash   TEXT         NULL,
  last_login_at   DATETIME(3)  NULL,
  created_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at      DATETIME(3)  NULL,
  -- Emulate Postgres partial unique index (WHERE deleted_at IS NULL)
  active_mobile   VARCHAR(15)  GENERATED ALWAYS AS (IF(deleted_at IS NULL, mobile, NULL)) STORED,
  active_email    VARCHAR(255) GENERATED ALWAYS AS (IF(deleted_at IS NULL AND email IS NOT NULL, email, NULL)) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_mobile_active (active_mobile),
  UNIQUE KEY uq_users_email_active (active_email),
  KEY idx_users_role (role),
  KEY idx_users_account_status (account_status),
  KEY idx_users_mobile (mobile)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id          CHAR(36)    NOT NULL,
  user_id     CHAR(36)    NOT NULL,
  token_hash  VARCHAR(64) NOT NULL, -- SHA-256 hex of raw JWT
  ip_address  VARCHAR(45) NULL,
  user_agent  TEXT        NULL,
  expires_at  DATETIME(3) NOT NULL,
  revoked_at  DATETIME(3) NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_sessions_user_id (user_id),
  KEY idx_sessions_token_hash (token_hash),
  KEY idx_sessions_expires_at (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS otp_verifications (
  id            CHAR(36)    NOT NULL,
  mobile        VARCHAR(15) NOT NULL,
  otp_hash      VARCHAR(64) NOT NULL, -- SHA-256(otp || salt)
  salt          VARCHAR(64) NOT NULL,
  purpose       ENUM('REGISTRATION','LOGIN','LEAD_SUBMIT','PARENTAL_CONSENT') NOT NULL,
  attempt_count TINYINT     NOT NULL DEFAULT 0,
  verified      TINYINT(1)  NOT NULL DEFAULT 0,
  expires_at    DATETIME(3) NOT NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_otp_mobile_purpose (mobile, purpose),
  KEY idx_otp_mobile_created (mobile, created_at),
  KEY idx_otp_expires (expires_at),
  CONSTRAINT chk_otp_attempts CHECK (attempt_count <= 3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only DPDP Act 2023 consent log (protected by triggers below)
CREATE TABLE IF NOT EXISTS consent_logs (
  id                   CHAR(36)    NOT NULL,
  user_id              CHAR(36)    NOT NULL,
  consent_version      VARCHAR(20) NOT NULL,
  purpose              VARCHAR(60) NOT NULL,
  accepted_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ip_address           VARCHAR(45) NULL,
  parental_consent     TINYINT(1)  NOT NULL DEFAULT 0,
  parental_mobile_hash VARCHAR(64) NULL, -- SHA-256 only; never raw mobile
  PRIMARY KEY (id),
  KEY idx_consent_user (user_id, purpose, accepted_at),
  CONSTRAINT fk_consent_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 2. Geography Tables (coords never returned in public APIs)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS cities (
  id          CHAR(36)     NOT NULL,
  name        VARCHAR(100) NOT NULL,
  state       VARCHAR(100) NULL,
  is_active   TINYINT(1)   NOT NULL DEFAULT 0,
  created_by  CHAR(36)     NOT NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_city_name_state (name, state),
  KEY idx_cities_active (is_active),
  CONSTRAINT fk_cities_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS areas (
  id          CHAR(36)      NOT NULL,
  city_id     CHAR(36)      NOT NULL,
  name        VARCHAR(150)  NOT NULL,
  pincode     VARCHAR(10)   NOT NULL,
  latitude    DECIMAL(10,7) NOT NULL,
  longitude   DECIMAL(10,7) NOT NULL,
  is_active   TINYINT(1)    NOT NULL DEFAULT 1,
  created_by  CHAR(36)      NOT NULL,
  created_at  DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_area_city_name_pin (city_id, name, pincode),
  KEY idx_areas_city (city_id),
  KEY idx_areas_pincode (pincode),
  KEY idx_areas_lat_lng (latitude, longitude),
  CONSTRAINT fk_areas_city FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE CASCADE,
  CONSTRAINT fk_areas_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. Profiles & Blacklist
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS agency_profiles (
  id               CHAR(36)      NOT NULL,
  user_id          CHAR(36)      NOT NULL,
  agency_name      VARCHAR(200)  NOT NULL,
  contact_person   VARCHAR(120)  NULL,
  address          TEXT          NULL,
  city_id          CHAR(36)      NULL,
  staff_limit      SMALLINT      NOT NULL DEFAULT 5,
  commission_rate  DECIMAL(5,2)  NULL,
  logo_s3_key      TEXT          NULL,
  gst_number       VARCHAR(15)   NULL,
  created_by       CHAR(36)      NOT NULL,
  last_active_at   DATETIME(3)   NULL,
  created_at       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at       DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at       DATETIME(3)   NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agency_user (user_id),
  UNIQUE KEY uq_agency_name (agency_name),
  KEY idx_agency_last_active (last_active_at),
  CONSTRAINT fk_agency_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_agency_city FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL,
  CONSTRAINT fk_agency_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_profiles (
  id                      CHAR(36)     NOT NULL,
  user_id                 CHAR(36)     NOT NULL,
  bio                     TEXT         NULL,
  years_experience        SMALLINT     NULL,
  photo_s3_key            TEXT         NULL,
  stream                  VARCHAR(50)  NULL,
  teaching_mode           ENUM('ONLINE','OFFLINE','BOTH') NULL,
  class_type              ENUM('SINGLE','GROUP') NULL,
  city_id                 CHAR(36)     NULL,
  is_verified             TINYINT(1)   NOT NULL DEFAULT 0,
  availability_status     ENUM('AVAILABLE','BUSY') NOT NULL DEFAULT 'AVAILABLE',
  is_inactive             TINYINT(1)   NOT NULL DEFAULT 0,
  profile_completeness    TINYINT      NOT NULL DEFAULT 0,
  lead_count_window       SMALLINT     NOT NULL DEFAULT 0,
  lead_count_today        SMALLINT     NOT NULL DEFAULT 0,
  lead_day_date           DATE         NULL,
  lead_window_reset_at    DATETIME(3)  NULL,
  busy_since              DATETIME(3)  NULL,
  response_rate           DECIMAL(5,2) NOT NULL DEFAULT 50.00,
  acceptance_rate         DECIMAL(5,2) NOT NULL DEFAULT 50.00,
  consecutive_ignores     SMALLINT     NOT NULL DEFAULT 0,
  penalty_expires_at      DATETIME(3)  NULL,
  response_penalty_active TINYINT(1)   NOT NULL DEFAULT 0,
  last_lead_assigned_at   DATETIME(3)  NULL,
  last_login_at           DATETIME(3)  NULL,
  last_round_robin_at     DATETIME(3)  NULL,
  agency_id               CHAR(36)     NULL,
  direct_access           TINYINT(1)   NOT NULL DEFAULT 0,
  stale_flagged_at        DATETIME(3)  NULL,
  rating_avg              DECIMAL(3,2) NULL,
  rating_count            INT          NOT NULL DEFAULT 0,
  created_at              DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at              DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at              DATETIME(3)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tp_user (user_id),
  KEY idx_tp_verified (is_verified),
  KEY idx_tp_availability (availability_status),
  KEY idx_tp_city (city_id),
  KEY idx_tp_agency (agency_id),
  CONSTRAINT fk_tp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_tp_city FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL,
  CONSTRAINT fk_tp_agency FOREIGN KEY (agency_id) REFERENCES agency_profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_profiles (
  id          CHAR(36)     NOT NULL,
  user_id     CHAR(36)     NOT NULL,
  full_name   VARCHAR(120) NULL,
  area_id     CHAR(36)     NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sp_user (user_id),
  CONSTRAINT fk_sp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_sp_area FOREIGN KEY (area_id) REFERENCES areas(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_blacklist (
  id          CHAR(36)    NOT NULL,
  mobile      VARCHAR(15) NOT NULL,
  reason      TEXT        NULL,
  created_by  CHAR(36)    NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_blacklist_mobile (mobile),
  CONSTRAINT fk_bl_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. 4-Tier Subject Hierarchy
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS subject_categories (
  id          CHAR(36)     NOT NULL,
  name        VARCHAR(100) NOT NULL,
  deleted_at  DATETIME(3)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cat_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS boards (
  id          CHAR(36)     NOT NULL,
  category_id CHAR(36)     NOT NULL,
  name        VARCHAR(100) NOT NULL,
  deleted_at  DATETIME(3)  NULL,
  PRIMARY KEY (id),
  KEY idx_boards_cat (category_id),
  CONSTRAINT fk_boards_cat FOREIGN KEY (category_id) REFERENCES subject_categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS levels (
  id          CHAR(36)     NOT NULL,
  board_id    CHAR(36)     NOT NULL,
  name        VARCHAR(100) NOT NULL,
  sort_order  SMALLINT     NOT NULL DEFAULT 0,
  deleted_at  DATETIME(3)  NULL,
  PRIMARY KEY (id),
  KEY idx_levels_board (board_id),
  CONSTRAINT fk_levels_board FOREIGN KEY (board_id) REFERENCES boards(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subjects (
  id          CHAR(36)     NOT NULL,
  level_id    CHAR(36)     NOT NULL,
  name        VARCHAR(100) NOT NULL,
  deleted_at  DATETIME(3)  NULL,
  PRIMARY KEY (id),
  KEY idx_subjects_level (level_id),
  CONSTRAINT fk_subjects_level FOREIGN KEY (level_id) REFERENCES levels(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subject_addition_requests (
  id             CHAR(36)     NOT NULL,
  tutor_id       CHAR(36)     NOT NULL,
  requested_name VARCHAR(200) NOT NULL,
  level_id       CHAR(36)     NULL,
  reason         TEXT         NULL,
  status         ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  reviewed_by    CHAR(36)     NULL,
  created_at     DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  CONSTRAINT fk_sar_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id),
  CONSTRAINT fk_sar_level FOREIGN KEY (level_id) REFERENCES levels(id) ON DELETE SET NULL,
  CONSTRAINT fk_sar_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. Junction Tables & Density Caps
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS tutor_subjects (
  id          CHAR(36)    NOT NULL,
  tutor_id    CHAR(36)    NOT NULL,
  subject_id  CHAR(36)    NOT NULL,
  level_id    CHAR(36)    NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_tutor_subject_level (tutor_id, subject_id, level_id),
  KEY idx_ts_composite (subject_id, level_id, tutor_id),
  CONSTRAINT fk_ts_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_ts_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
  CONSTRAINT fk_ts_level FOREIGN KEY (level_id) REFERENCES levels(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_service_areas (
  id         CHAR(36)      NOT NULL,
  tutor_id   CHAR(36)      NOT NULL,
  area_id    CHAR(36)      NOT NULL,
  pincode    VARCHAR(10)   NOT NULL,
  latitude   DECIMAL(10,7) NULL,
  longitude  DECIMAL(10,7) NULL,
  created_at DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_tutor_area (tutor_id, area_id),
  KEY idx_tsa_area (area_id),
  KEY idx_tsa_pincode (pincode),
  CONSTRAINT fk_tsa_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_tsa_area FOREIGN KEY (area_id) REFERENCES areas(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_density_caps (
  id          CHAR(36)    NOT NULL,
  subject_id  CHAR(36)    NOT NULL,
  level_id    CHAR(36)    NOT NULL,
  pincode     VARCHAR(10) NOT NULL,
  max_tutors  SMALLINT    NOT NULL,
  created_by  CHAR(36)    NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_density_cap (subject_id, level_id, pincode),
  CONSTRAINT fk_dc_subject FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
  CONSTRAINT fk_dc_level FOREIGN KEY (level_id) REFERENCES levels(id) ON DELETE CASCADE,
  CONSTRAINT fk_dc_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_dc_max CHECK (max_tutors > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. Lead Engine Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS student_requirements (
  id                   CHAR(36)     NOT NULL,
  user_id              CHAR(36)     NULL,
  anonymous_session_id CHAR(36)     NULL,
  subject_id           CHAR(36)     NOT NULL,
  level_id             CHAR(36)     NOT NULL,
  area_id              CHAR(36)     NOT NULL,
  preferred_mode       ENUM('ONLINE','OFFLINE','BOTH') NULL,
  preferred_timing     VARCHAR(100) NULL,
  class_frequency      VARCHAR(100) NULL,
  budget_min           INT          NULL,
  budget_max           INT          NULL,
  contact_name         VARCHAR(120) NOT NULL,
  contact_mobile       VARCHAR(15)  NOT NULL,
  created_at           DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_sr_area (area_id),
  KEY idx_sr_subject_level (subject_id, level_id),
  CONSTRAINT fk_sr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_sr_subject FOREIGN KEY (subject_id) REFERENCES subjects(id),
  CONSTRAINT fk_sr_level FOREIGN KEY (level_id) REFERENCES levels(id),
  CONSTRAINT fk_sr_area FOREIGN KEY (area_id) REFERENCES areas(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leads (
  id                    CHAR(36)     NOT NULL,
  requirement_id        CHAR(36)     NOT NULL,
  status                ENUM('UNASSIGNED','ASSIGNED','ACCEPTED','DEMO_SCHEDULED','CONVERTED','CLOSED','EXPIRED_SLA') NOT NULL DEFAULT 'UNASSIGNED',
  processing_state      ENUM('PENDING','MATCHING','ASSIGNED','FAILED') NOT NULL DEFAULT 'PENDING',
  assigned_to_agency_id CHAR(36)     NULL,
  accepted_by_tutor_id  CHAR(36)     NULL,
  agency_routed_at      DATETIME(3)  NULL,
  admin_notes           TEXT         NULL,
  close_reason          VARCHAR(100) NULL,
  stale_flagged_at      DATETIME(3)  NULL,
  sla_expires_at        DATETIME(3)  GENERATED ALWAYS AS (DATE_ADD(created_at, INTERVAL 90 MINUTE)) STORED,
  created_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at            DATETIME(3)  NULL,
  PRIMARY KEY (id),
  KEY idx_leads_status (status),
  KEY idx_leads_processing (processing_state),
  CONSTRAINT fk_leads_req FOREIGN KEY (requirement_id) REFERENCES student_requirements(id),
  CONSTRAINT fk_leads_agency FOREIGN KEY (assigned_to_agency_id) REFERENCES agency_profiles(id) ON DELETE SET NULL,
  CONSTRAINT fk_leads_tutor FOREIGN KEY (accepted_by_tutor_id) REFERENCES tutor_profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_assignments (
  id                      CHAR(36)    NOT NULL,
  lead_id                 CHAR(36)    NOT NULL,
  tutor_id                CHAR(36)    NOT NULL,
  status                  ENUM('ASSIGNED','ACCEPTED','REJECTED','TIMEOUT') NOT NULL DEFAULT 'ASSIGNED',
  assigned_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  responded_at            DATETIME(3) NULL,
  accepted_at             DATETIME(3) NULL,
  rejection_reason        TEXT        NULL,
  created_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  -- INVARIANT #1: Only ONE ASSIGNED lead_assignment per lead at any time
  -- Maintained by trg_la_before_insert / trg_la_before_update for MySQL 8.0 + MariaDB compatibility
  active_assigned_lead_id CHAR(36)    NULL DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lead_single_assigned (active_assigned_lead_id),
  KEY idx_la_lead (lead_id),
  KEY idx_la_tutor (tutor_id),
  CONSTRAINT fk_la_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_la_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS lead_events (
  id          CHAR(36)    NOT NULL,
  lead_id     CHAR(36)    NOT NULL,
  event_type  VARCHAR(60) NOT NULL,
  actor_id    CHAR(36)    NULL,
  payload     JSON        NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_le_lead (lead_id),
  CONSTRAINT fk_le_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE,
  CONSTRAINT fk_le_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. Supporting, Governance, Notifications & Audit Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS tutor_metrics (
  id                        CHAR(36)     NOT NULL,
  tutor_id                  CHAR(36)     NOT NULL,
  response_rate             DECIMAL(5,2) NOT NULL DEFAULT 50.00,
  acceptance_rate           DECIMAL(5,2) NOT NULL DEFAULT 50.00,
  avg_response_time_minutes DECIMAL(8,2) NULL,
  leads_assigned_90d        INT          NOT NULL DEFAULT 0,
  leads_responded_90d       INT          NOT NULL DEFAULT 0,
  leads_accepted_90d        INT          NOT NULL DEFAULT 0,
  last_updated_at           DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  response_penalty_active   TINYINT(1)   NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tm_tutor (tutor_id),
  CONSTRAINT fk_tm_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_documents (
  id                  CHAR(36)     NOT NULL,
  tutor_id            CHAR(36)     NOT NULL,
  doc_type            ENUM('AADHAAR','PASSPORT','VOTER_ID','DEGREE_CERTIFICATE','MARKSHEET','SUBJECT_QUALIFICATION','OTHER') NOT NULL,
  s3_key              TEXT         NOT NULL,
  original_name       VARCHAR(255) NULL,
  file_size_bytes     INT          NULL,
  mime_type           VARCHAR(100) NULL,
  virus_scan_ok       TINYINT(1)   NOT NULL DEFAULT 0,
  ocr_confidence      DECIMAL(5,2) NULL,
  redaction_locked_by CHAR(36)     NULL,
  status              ENUM('PENDING','VIRUS_SCAN_OK','MANUAL_REDACTION_REQUIRED','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  reviewed_by         CHAR(36)     NULL,
  reviewed_at         DATETIME(3)  NULL,
  rejection_note      TEXT         NULL,
  created_at          DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_docs_tutor (tutor_id),
  KEY idx_docs_status (status),
  CONSTRAINT fk_docs_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_docs_locker FOREIGN KEY (redaction_locked_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_docs_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_busy_slots (
  id          CHAR(36)    NOT NULL,
  tutor_id    CHAR(36)    NOT NULL,
  day_of_week TINYINT     NULL, -- 0=Sun..6=Sat; NULL=every day
  slot_start  TIME        NOT NULL,
  slot_end    TIME        NOT NULL,
  created_by  CHAR(36)    NOT NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_tbs_tutor (tutor_id),
  CONSTRAINT fk_tbs_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_tbs_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS complaints (
  id               CHAR(36)    NOT NULL,
  against_tutor_id CHAR(36)    NOT NULL,
  filed_by         CHAR(36)    NOT NULL,
  lead_id          CHAR(36)    NULL,
  description      TEXT        NOT NULL,
  status           ENUM('OPEN','UNDER_REVIEW','RESOLVED_NO_ACTION','WARNING_ISSUED','SUSPENDED','CLOSED') NOT NULL DEFAULT 'OPEN',
  reviewed_by      CHAR(36)    NULL,
  reviewed_at      DATETIME(3) NULL,
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at       DATETIME(3) NULL,
  PRIMARY KEY (id),
  KEY idx_cmp_tutor (against_tutor_id),
  KEY idx_cmp_status (status),
  CONSTRAINT fk_cmp_tutor FOREIGN KEY (against_tutor_id) REFERENCES tutor_profiles(id),
  CONSTRAINT fk_cmp_filer FOREIGN KEY (filed_by) REFERENCES users(id),
  CONSTRAINT fk_cmp_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL,
  CONSTRAINT fk_cmp_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_warnings (
  id           CHAR(36)    NOT NULL,
  tutor_id     CHAR(36)    NOT NULL,
  complaint_id CHAR(36)    NULL,
  issued_by    CHAR(36)    NOT NULL,
  note         TEXT        NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  CONSTRAINT fk_tw_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_tw_complaint FOREIGN KEY (complaint_id) REFERENCES complaints(id) ON DELETE SET NULL,
  CONSTRAINT fk_tw_issuer FOREIGN KEY (issued_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS profile_change_requests (
  id          CHAR(36)    NOT NULL,
  tutor_id    CHAR(36)    NOT NULL,
  field_name  VARCHAR(60) NOT NULL,
  old_value   JSON        NULL,
  new_value   JSON        NOT NULL,
  reason      TEXT        NULL,
  status      ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  reviewed_by CHAR(36)    NULL,
  reviewed_at DATETIME(3) NULL,
  review_note TEXT        NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  CONSTRAINT fk_pcr_tutor FOREIGN KEY (tutor_id) REFERENCES tutor_profiles(id) ON DELETE CASCADE,
  CONSTRAINT fk_pcr_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id          CHAR(36)     NOT NULL,
  user_id     CHAR(36)     NOT NULL,
  type        VARCHAR(60)  NOT NULL,
  title       VARCHAR(200) NULL,
  body        TEXT         NULL,
  is_read     TINYINT(1)   NOT NULL DEFAULT 0,
  payload     JSON         NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_notif_user (user_id, is_read),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id              CHAR(36)    NOT NULL,
  notification_id CHAR(36)    NOT NULL,
  channel         ENUM('SMS','IN_APP','EMAIL','WHATSAPP') NOT NULL,
  status          ENUM('PENDING','SENT','FAILED','RETRYING') NOT NULL DEFAULT 'PENDING',
  attempt_count   TINYINT     NOT NULL DEFAULT 0,
  last_attempt_at DATETIME(3) NULL,
  delivered_at    DATETIME(3) NULL,
  PRIMARY KEY (id),
  CONSTRAINT fk_nd_notif FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Immutable audit trail (protected by triggers below)
CREATE TABLE IF NOT EXISTS audit_logs (
  id          CHAR(36)     NOT NULL,
  actor_id    CHAR(36)     NULL,
  action      VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60)  NULL,
  entity_id   CHAR(36)     NULL,
  old_value   JSON         NULL,
  new_value   JSON         NULL,
  ip_address  VARCHAR(45)  NULL,
  created_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS abuse_flags (
  id          CHAR(36)    NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id   CHAR(36)    NOT NULL,
  reason      TEXT        NULL,
  flagged_by  CHAR(36)    NULL,
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_abuse_entity (entity_type, entity_id),
  CONSTRAINT fk_abuse_flagger FOREIGN KEY (flagged_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. Views (matchable tutors — three-field availability gate §17.6)
-- ----------------------------------------------------------------------------

CREATE OR REPLACE VIEW v_matchable_tutors AS
SELECT
  tp.id AS tutor_id,
  tp.user_id,
  tp.agency_id,
  tp.city_id,
  tp.teaching_mode,
  tp.direct_access,
  tp.response_rate,
  tp.acceptance_rate,
  tp.profile_completeness,
  tp.consecutive_ignores,
  tp.penalty_expires_at,
  tp.lead_count_window,
  tp.lead_count_today,
  tp.last_round_robin_at,
  IF(tp.penalty_expires_at IS NOT NULL AND tp.penalty_expires_at > NOW(3), 1, 0) AS response_penalty_active
FROM tutor_profiles tp
JOIN users u ON u.id = tp.user_id
WHERE u.account_status = 'ACTIVE'
  AND tp.availability_status = 'AVAILABLE'
  AND tp.is_inactive = 0
  AND tp.is_verified = 1
  AND tp.deleted_at IS NULL
  AND u.deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 9. Triggers (Append-Only Audit/Consent, Max 5 Single-City Areas, Self-Complaint)
-- ----------------------------------------------------------------------------

DELIMITER $$

DROP TRIGGER IF EXISTS trg_consent_no_update$$
CREATE TRIGGER trg_consent_no_update
BEFORE UPDATE ON consent_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consent_logs is append-only';
END$$

DROP TRIGGER IF EXISTS trg_consent_no_delete$$
CREATE TRIGGER trg_consent_no_delete
BEFORE DELETE ON consent_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consent_logs is append-only';
END$$

DROP TRIGGER IF EXISTS trg_audit_no_update$$
CREATE TRIGGER trg_audit_no_update
BEFORE UPDATE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is immutable';
END$$

DROP TRIGGER IF EXISTS trg_audit_no_delete$$
CREATE TRIGGER trg_audit_no_delete
BEFORE DELETE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is immutable';
END$$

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

DROP TRIGGER IF EXISTS trg_prevent_self_complaint$$
CREATE TRIGGER trg_prevent_self_complaint
BEFORE INSERT ON complaints
FOR EACH ROW
BEGIN
  DECLARE v_tutor_user CHAR(36);
  SELECT user_id INTO v_tutor_user FROM tutor_profiles WHERE id = NEW.against_tutor_id;
  IF v_tutor_user IS NOT NULL AND NEW.filed_by = v_tutor_user THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDATION_ERROR: Cannot file complaint against yourself';
  END IF;
END$$

DROP TRIGGER IF EXISTS trg_la_before_insert$$
CREATE TRIGGER trg_la_before_insert
BEFORE INSERT ON lead_assignments
FOR EACH ROW
BEGIN
  SET NEW.active_assigned_lead_id = IF(NEW.status = 'ASSIGNED', NEW.lead_id, NULL);
END$$

DROP TRIGGER IF EXISTS trg_la_before_update$$
CREATE TRIGGER trg_la_before_update
BEFORE UPDATE ON lead_assignments
FOR EACH ROW
BEGIN
  SET NEW.active_assigned_lead_id = IF(NEW.status = 'ASSIGNED', NEW.lead_id, NULL);
END$$

DELIMITER ;
