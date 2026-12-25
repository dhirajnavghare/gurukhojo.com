import React from "react";

export function KpiCard({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "default" | "brand" | "green" | "amber" | "red";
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

  return (
    <div className={`gk-card p-4 border-l-4 ${accent}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--mid)]">
        {label}
      </div>
      <div className="mt-1.5 text-2xl font-bold text-[var(--dark)] tracking-tight">
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-[var(--mid)]">{sub}</div>}
    </div>
  );
}
