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
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${STYLES[variant]}`}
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
