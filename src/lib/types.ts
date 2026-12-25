// Domain types mirroring gurukhojo-backend-v14 (Blueprint v30)

export type UserRole =
  | "PUBLIC"
  | "STUDENT"
  | "TUTOR"
  | "AGENCY_ADMIN"
  | "STAFF"
  | "MAIN_ADMIN";

export type AccountStatus =
  | "PENDING"
  | "UNDER_REVIEW"
  | "ACTIVE"
  | "WAITLIST"
  | "SUSPENDED"
  | "REJECTED"
  | "DELETED";

export type AvailabilityStatus = "AVAILABLE" | "BUSY";
export type TeachingMode = "ONLINE" | "OFFLINE" | "BOTH";
export type ClassType = "SINGLE" | "GROUP";

export type DocType =
  | "AADHAAR"
  | "PASSPORT"
  | "VOTER_ID"
  | "DEGREE_CERTIFICATE"
  | "MARKSHEET"
  | "SUBJECT_QUALIFICATION"
  | "OTHER";

export type DocStatus =
  | "PENDING"
  | "VIRUS_SCAN_OK"
  | "MANUAL_REDACTION_REQUIRED"
  | "APPROVED"
  | "REJECTED";

export type LeadStatus =
  | "UNASSIGNED"
  | "ASSIGNED"
  | "ACCEPTED"
  | "DEMO_SCHEDULED"
  | "CONVERTED"
  | "CLOSED"
  | "EXPIRED_SLA";

export type AssignmentStatus =
  | "ASSIGNED"
  | "ACCEPTED"
  | "REJECTED"
  | "TIMEOUT";

export type RequestStatus = "PENDING" | "APPROVED" | "REJECTED";

export type OtpPurpose =
  | "REGISTRATION"
  | "LOGIN"
  | "LEAD_SUBMIT"
  | "PARENTAL_CONSENT";

export type StudentSessionMode = "ANONYMOUS" | "OTP_TEMP" | "REGISTERED";

export interface ApiErrorEnvelope {
  error_code: string;
  message: string;
  timestamp: string;
  request_id: string;
}

export interface City {
  id: string;
  name: string;
  state: string;
  is_active: boolean;
  area_count: number;
  active_tutors: number;
}

/** Public area representation — never includes lat/lng (§7.2, §16.1) */
export interface AreaPublic {
  id: string;
  city_id: string;
  city_name?: string;
  name: string;
  pincode: string;
  is_active: boolean;
}

export interface SubjectItem {
  id: string;
  name: string;
}

export interface LevelFull {
  id: string;
  name: string;
  sort_order: number;
  subjects: SubjectItem[];
}

export interface BoardFull {
  id: string;
  name: string;
  levels: LevelFull[];
}

export interface SubjectHierarchyFull {
  id: string;
  name: string;
  boards: BoardFull[];
}

export interface SearchDataResponse {
  categories: SubjectHierarchyFull[];
  areas: AreaPublic[];
}

export interface TutorCard {
  id: string;
  full_name: string;
  bio: string;
  years_experience: number;
  stream: string;
  teaching_mode: TeachingMode;
  class_type: ClassType;
  availability_status: AvailabilityStatus;
  response_rate: number;
  acceptance_rate: number;
  profile_completeness: number;
  composite_score: number;
  distance_km: number | null;
  service_areas: string[];
  subjects: Array<{ subject_id: string; subject_name: string; level_id: string; level_name: string }>;
  is_verified: boolean;
  response_penalty_active?: boolean;
  agency_id?: string | null;
  direct_access?: boolean;
}

export interface SearchResults {
  tutors: TutorCard[];
  next_cursor: string | null;
  total_count: number;
}

export interface LeadItem {
  id: string;
  assignment_id?: string;
  student_name: string;
  student_mobile?: string; // Hidden until lead ACCEPTED (§10, invariant #10)
  subject_name: string;
  level_name: string;
  area_name: string;
  city_name: string;
  preferred_mode: TeachingMode;
  preferred_timing: string;
  budget_min: number;
  budget_max: number;
  status: LeadStatus;
  assigned_tutor_name: string | null;
  agency_name: string | null;
  created_at: string;
  assigned_at?: string;
  timeout_minutes_left?: number;
  escalated?: boolean; // 4-hour alert
  stale_72h?: boolean; // 72-hour stagnant accepted alert
  close_reason?: string;
}

export interface VerificationQueueItem {
  id: string;
  full_name: string;
  city_name: string;
  stream: string;
  years_experience: number;
  subjects: string[];
  service_areas: string[];
  profile_completeness: number;
  documents_count: number;
  ocr_status: DocStatus;
  submitted_at: string;
  density_status: "OK" | "AT_CAP";
}

export interface RedactionQueueItem {
  id: string;
  tutor_id: string;
  tutor_name: string;
  doc_type: DocType;
  original_name: string;
  ocr_confidence: number;
  locked_by: string | null;
  lock_expires_in_min: number | null;
  uploaded_at: string;
  masked_last4: string;
}

export interface UpdateRequestItem {
  id: string;
  tutor_name: string;
  field_name: string;
  old_value: string;
  new_value: string;
  reason: string;
  status: RequestStatus;
  created_at: string;
}

export interface SubjectAdditionRequestItem {
  id: string;
  tutor_name: string;
  city_name: string;
  level_name: string;
  requested_name: string;
  reason: string;
  status: RequestStatus;
  created_at: string;
}

export interface DensityCapItem {
  id: string;
  subject_name: string;
  level_name: string;
  area_name: string;
  pincode: string;
  active_tutors: number;
  waitlisted_tutors: number;
  max_tutors: number;
}

export interface AgencyItem {
  id: string;
  agency_name: string;
  contact_person: string;
  city_name: string;
  gst_number: string;
  account_status: AccountStatus;
  tutors_count: number;
  open_leads: number;
  staff_used: number;
  staff_limit: number;
  commission_rate: number;
  last_active_minutes_ago: number;
}

export interface StaffMember {
  id: string;
  full_name: string;
  mobile: string;
  scope: "PLATFORM" | "AGENCY";
  agency_name?: string;
  modules: string[];
  account_status: AccountStatus;
  last_login_at: string;
}

export type ComplaintStatus =
  | "OPEN"
  | "UNDER_REVIEW"
  | "RESOLVED_NO_ACTION"
  | "WARNING_ISSUED"
  | "SUSPENDED"
  | "CLOSED";

export interface ComplaintItem {
  id: string;
  tutor_name: string;
  filed_by: string;
  lead_id: string;
  category: string;
  description: string;
  status: ComplaintStatus;
  created_at: string;
}

export interface BlacklistEntry {
  id: string;
  mobile: string;
  reason: string;
  created_by: string;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  actor_name: string;
  actor_role: UserRole;
  action: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  created_at: string;
}

export interface BusySlot {
  id: string;
  day_of_week: number; // 0 = Sun ... 6 = Sat
  slot_start: string;
  slot_end: string;
}

export interface ConsentRecord {
  id: string;
  consent_version: string;
  purpose: string;
  accepted_at: string;
  parental_consent: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  type: "LEAD" | "VERIFICATION" | "ALERT" | "SYSTEM";
  is_read: boolean;
  created_at: string;
}

/** GSTIN format enforced per Blueprint §20.3 */
export const GSTIN_REGEX =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/** Composite score matching Blueprint §11.3 & v14 search_provider.rs */
export function computeCompositeScore(
  responseRate: number,
  acceptanceRate: number,
  profileCompleteness: number,
  distanceKm: number | null,
  penaltyActive = false
): number {
  const distanceScore = distanceKm !== null ? 1 / (1 + distanceKm) : 0.5;
  const raw =
    0.4 * (responseRate / 100) +
    0.3 * (acceptanceRate / 100) +
    0.15 * distanceScore +
    0.15 * (profileCompleteness / 100);
  const adjusted = penaltyActive ? raw * 0.5 : raw;
  return Math.round(adjusted * 1000) / 10; // percentage 0-100
}

/** Human-friendly display label for teaching mode (avoid raw enum codes in UI). */
export function formatTeachingMode(mode: string): string {
  if (mode === "ONLINE") return "Online";
  if (mode === "OFFLINE") return "At Home / In-Person";
  if (mode === "BOTH") return "Home & Online";
  return mode;
}

/** Human-friendly display label for class format (avoid raw enum codes in UI). */
export function formatClassType(classType: string): string {
  if (classType === "SINGLE") return "One-on-One";
  if (classType === "GROUP") return "Small Group";
  return classType;
}
