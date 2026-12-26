import React from "react";
import { Breadcrumbs, type BreadcrumbItem } from "@/components/Breadcrumbs";

export function PageHeader({
  title,
  description,
  breadcrumbs,
  badge,
  actions,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-[1.7rem] font-bold tracking-tight text-[var(--dark)] leading-snug">
              {title}
            </h1>
            {badge}
          </div>
          {description && (
            <p className="text-sm text-[var(--mid)] leading-relaxed">{description}</p>
          )}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
    </div>
  );
}
