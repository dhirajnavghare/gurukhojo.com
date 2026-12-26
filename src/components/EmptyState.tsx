import React from "react";

export function EmptyState({
  icon,
  title,
  description,
  action,
  tone = "default",
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  tone?: "default" | "success";
}) {
  return (
    <div className="gk-card px-6 py-10 text-center space-y-3">
      {icon && (
        <div
          className={`w-11 h-11 mx-auto rounded-full flex items-center justify-center ${
            tone === "success"
              ? "bg-[var(--green-light)] text-[var(--green)]"
              : "bg-[var(--brand-pale)] text-[var(--brand)]"
          }`}
        >
          {icon}
        </div>
      )}
      <div className="space-y-1 max-w-md mx-auto">
        <h2
          className={`text-base font-bold ${
            tone === "success" ? "text-[var(--green)]" : "text-[var(--dark)]"
          }`}
        >
          {title}
        </h2>
        {description && (
          <p className="text-sm text-[var(--mid)] leading-relaxed">{description}</p>
        )}
      </div>
      {action && <div className="pt-1 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
