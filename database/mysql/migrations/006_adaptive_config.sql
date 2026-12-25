-- ============================================================================
-- Migration 006: Adaptive Capability Config & Channel-Agnostic Auth
-- Deploy-time migration only — do NOT run at app startup or request time.
-- Strictly additive & backward-compatible with MySQL 8.0 / MariaDB 10.6+.
-- Preserves all existing users, sessions, OTPs, leads, and settings rows.
-- ============================================================================

-- Allow email-only accounts alongside existing mobile accounts
ALTER TABLE users
  MODIFY COLUMN mobile VARCHAR(15) NULL,
  ADD COLUMN email_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER mobile_verified;

-- Allow OTP verification over SMS or EMAIL using channel-agnostic destination
ALTER TABLE otp_verifications
  MODIFY COLUMN mobile VARCHAR(15) NULL,
  ADD COLUMN channel ENUM('SMS','EMAIL') NOT NULL DEFAULT 'SMS' AFTER id,
  ADD COLUMN destination VARCHAR(255) NULL AFTER mobile,
  ADD INDEX idx_otp_dest_purpose (channel, destination, purpose),
  ADD INDEX idx_otp_dest_created (destination, created_at);

-- Backfill existing OTP rows so legacy lookups remain seamless
UPDATE otp_verifications
SET destination = mobile
WHERE destination IS NULL AND mobile IS NOT NULL;

-- Allow email-only student requirements alongside mobile requirements
ALTER TABLE student_requirements
  MODIFY COLUMN contact_mobile VARCHAR(15) NULL,
  ADD COLUMN contact_email VARCHAR(255) NULL AFTER contact_mobile,
  ADD INDEX idx_sr_email_subject_created (contact_email, subject_id, created_at);

-- Seed default adaptive platform configuration (idempotent INSERT IGNORE)
INSERT IGNORE INTO platform_settings (setting_key, setting_value, description) VALUES
  ('auth_mode', '"AUTO"', 'Authentication channel mode: AUTO | EMAIL_ONLY | SMS_ONLY | EITHER | BOTH | DISABLED'),
  ('auth_otp_length', '6', 'OTP code digit length (4-8)'),
  ('auth_otp_ttl_seconds', '300', 'OTP validity window in seconds (60-900)'),
  ('auth_otp_max_attempts', '3', 'Maximum verification attempts per OTP (1-3; matches chk_otp_attempts)'),
  ('auth_otp_resend_cooldown_secs', '45', 'Minimum wait before resending OTP (15-300)'),
  ('auth_session_expiry_hours', '24', 'Authenticated session JWT lifetime in hours (1-168)'),
  ('auth_require_guardian_for_minors', 'true', 'Require separate guardian verification for users under 18'),
  ('feature_student_registration', 'true', 'Enable student OTP verification / registration'),
  ('feature_tutor_registration', 'true', 'Enable tutor onboarding & registration'),
  ('feature_agency_registration', 'true', 'Enable agency onboarding & creation'),
  ('feature_guest_browsing', 'true', 'Allow anonymous tutor search and profile browsing'),
  ('feature_tutor_document_verification', 'true', 'Enable tutor document upload & review'),
  ('feature_lead_generation', 'true', 'Enable submitting tuition requirements / leads'),
  ('feature_tutor_contact_visibility', 'true', 'Reveal student contact to tutor after lead acceptance'),
  ('feature_notifications', 'true', 'Enable outbound SMS/Email notifications'),
  ('feature_geographic_search', 'true', 'Enable area/distance matching in search'),
  ('feature_payments', 'false', 'Enable online payments (requires payment gateway provider)'),
  ('feature_reviews_ratings', 'false', 'Enable verified post-class reviews and ratings'),
  ('provider_email_enabled', 'true', 'Allow outbound Email (SMTP) when env credentials exist'),
  ('provider_sms_enabled', 'true', 'Allow outbound SMS (MSG91) when env credentials exist'),
  ('provider_whatsapp_enabled', 'false', 'Allow WhatsApp notifications when configured'),
  ('provider_storage_mode', '"LOCAL_PRIVATE"', 'Document storage mode: LOCAL_PRIVATE | S3'),
  ('provider_captcha_enabled', 'false', 'Require CAPTCHA token when CAPTCHA keys are configured'),
  ('provider_analytics_enabled', 'false', 'Enable privacy-respecting analytics when configured'),
  ('provider_payments_enabled', 'false', 'Enable payment gateway integration when configured'),
  ('regional_timezone', '"Asia/Kolkata"', 'Default platform operational timezone'),
  ('regional_currency', '"INR"', 'Default platform currency code'),
  ('regional_default_locale', '"en-IN"', 'Default UI locale');
