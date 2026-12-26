import React from "react";

type Variant =
  | "green"
  | "amber"
  | "red"
  | "blue"
  | "brand"
  | "purple"
  | "gray";

const STYLES: Record<Variant, string> = {
  green: "bg-[var(--green-light)] text-[var(--green)] border-[var(--green)]/25",
  amber: "bg-[var(--amber-light)] text-[var(--amber)] border-[var(--amber)]/25",
  red: "bg-[var(--red-light)] text-[var(--red)] border-[var(--red)]/25",
  blue: "bg-[var(--blue-light)] text-[var(--blue)] border-[var(--blue)]/25",
  brand: "bg-[var(--brand-light)] text-[var(--brand)] border-[var(--brand)]/25",
  purple: "bg-[var(--purple-light)] text-[var(--purple)] border-[var(--purple)]/25",
  gray: "bg-[var(--surface)] text-[var(--dark3)] border-[var(--border)]",
};

export function StatusBadge({
  children,
  variant = "gray",
}: {
  children: React.ReactNode;
  variant?: Variant;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${STYLES[variant]}`}
    >
      {children}
    </span>
  );
}

export function leadStatusVariant(status: string): Variant {
  switch (status) {
    case "CONVERTED":
      return "green";
    case "ACCEPTED":
    case "DEMO_SCHEDULED":
      return "blue";
    case "ASSIGNED":
      return "brand";
    case "UNASSIGNED":
      return "amber";
    case "EXPIRED_SLA":
    case "CLOSED":
      return "red";
    default:
      return "gray";
  }
}

export function accountStatusVariant(status: string): Variant {
  switch (status) {
    case "ACTIVE":
      return "green";
    case "PENDING":
    case "UNDER_REVIEW":
    case "WAITLIST":
      return "amber";
    case "SUSPENDED":
    case "REJECTED":
    case "DELETED":
      return "red";
    default:
      return "gray";
  }
}

const FRIENDLY_LABELS: Record<string, string> = {
  UNASSIGNED: "Finding Tutor",
  ASSIGNED: "Offered to Tutor",
  ACCEPTED: "Accepted",
  DEMO_SCHEDULED: "Demo Scheduled",
  CONVERTED: "Enrolled",
  EXPIRED_SLA: "Expired",
  CLOSED: "Closed",
  TIMEOUT: "No Reply",
  REJECTED: "Declined",
  PENDING: "Pending",
  UNDER_REVIEW: "In Review",
  WAITLIST: "Waitlisted",
  ACTIVE: "Active",
  SUSPENDED: "Suspended",
  DELETED: "Deleted",
  OPEN: "Open",
  REVIEWED: "Reviewed",
  RESOLVED: "Resolved",
  WARNING_ISSUED: "Warning Issued",
  RESOLVED_NO_ACTION: "Dismissed",
  MANUAL_REDACTION_REQUIRED: "Needs ID Masking",
  VIRUS_SCAN_OK: "Scan Passed",
  APPROVED: "Approved",
  NO_DOCS: "No Documents",
  DOC_VERIFICATION: "Document Check",
  COMPLAINT_MGMT: "Complaints",
  STUDENT_LEADS: "Student Requests",
  TUTOR_LEADS: "Tutor Enquiries",
  FEEDBACK_MGMT: "Feedback",
};

/** Convert backend enum constants to plain, readable labels for non-technical users. */
export function humanizeStatus(raw: string): string {
  const key = raw.toUpperCase();
  if (FRIENDLY_LABELS[key]) return FRIENDLY_LABELS[key];
  return raw
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}
