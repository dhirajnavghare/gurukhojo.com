import React from "react";

export function KpiCard({
  label,
  value,
  sub,
  tone = "default",
  icon,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "default" | "brand" | "green" | "amber" | "red";
  icon?: React.ReactNode;
}) {
  const accent =
    tone === "brand"
      ? "border-l-[var(--brand)]"
      : tone === "green"
      ? "border-l-[var(--green)]"
      : tone === "amber"
      ? "border-l-[var(--amber)]"
      : tone === "red"
      ? "border-l-[var(--red)]"
      : "border-l-[var(--border)]";

  const valueColor =
    tone === "brand"
      ? "text-[var(--brand)]"
      : tone === "green"
      ? "text-[var(--green)]"
      : tone === "amber"
      ? "text-[var(--amber)]"
      : tone === "red"
      ? "text-[var(--red)]"
      : "text-[var(--dark)]";

  return (
    <div className={`gk-card p-4 sm:p-5 border-l-4 ${accent}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-[var(--mid)] leading-tight">
          {label}
        </div>
        {icon && <span className="text-[var(--muted)] shrink-0">{icon}</span>}
      </div>
      <div className={`mt-1.5 text-2xl sm:text-[1.65rem] font-extrabold tracking-tight tabular-nums ${valueColor}`}>
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-[var(--mid)] leading-snug">{sub}</div>}
    </div>
  );
}
