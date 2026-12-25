"use client";

import React, { useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

const INITIAL_FEEDBACK = [
  {
    id: "fb-1",
    role: "STUDENT",
    category: "Search Experience",
    message: "Area filter works nicely in Dharampeth! Would love to filter by morning/evening slots too.",
    status: "OPEN" as "OPEN" | "REVIEWED" | "RESOLVED",
    created_at: "2h ago",
  },
  {
    id: "fb-2",
    role: "TUTOR",
    category: "Lead Notifications",
    message: "The 30-minute timer SMS reminder was clear and easy to act on.",
    status: "REVIEWED" as "OPEN" | "REVIEWED" | "RESOLVED",
    created_at: "1d ago",
  },
];

export default function AdminFeedbackPage() {
  const { showToast } = useRole();
  const [items, setItems] = useState(INITIAL_FEEDBACK);

  useEffect(() => {
    fetch("/api/v1/admin/feedback", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.items && data.items.length > 0) {
          setItems(
            data.items.map((x: { id: string; user_role: string; category: string; message: string; status: "OPEN" | "REVIEWED" | "RESOLVED"; created_at: string }) => ({
              id: x.id,
              role: x.user_role,
              category: x.category,
              message: x.message,
              status: x.status,
              created_at: String(x.created_at).slice(0, 10),
            }))
          );
        }
      })
      .catch(() => {});
  }, []);

  const resolve = async (id: string) => {
    setItems((prev) => prev.map((x) => (x.id === id ? { ...x, status: "RESOLVED" } : x)));
    await fetch("/api/v1/admin/feedback", {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status: "RESOLVED" }),
    }).catch(() => {});
    showToast(`Feedback ${id} marked RESOLVED`);
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)] flex items-center gap-2">
          <MessageSquare className="w-6 h-6 text-[var(--brand)]" />
          Feedback Management
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Tutor and student feedback items backed by <code>feedback_items</code> (Migration 003).
        </p>
      </div>

      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.id} className="gk-card p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusBadge variant={item.role === "TUTOR" ? "green" : "blue"}>{item.role}</StatusBadge>
                <span className="text-sm font-bold text-[var(--dark)]">{item.category}</span>
                <StatusBadge variant={item.status === "RESOLVED" ? "green" : item.status === "REVIEWED" ? "amber" : "brand"}>
                  {item.status}
                </StatusBadge>
              </div>
              <span className="text-xs text-[var(--mid)]">{item.created_at}</span>
            </div>
            <p className="text-xs text-[var(--dark3)]">{item.message}</p>
            {item.status !== "RESOLVED" && (
              <button type="button" onClick={() => resolve(item.id)} className="gk-btn-outline text-xs py-1">
                Mark Resolved
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
