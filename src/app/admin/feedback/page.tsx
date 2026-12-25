"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { useRole } from "@/lib/role-context";

interface FeedbackRow {
  id: string;
  role: string;
  category: string;
  message: string;
  status: "OPEN" | "REVIEWED" | "RESOLVED";
  created_at: string;
}

export default function AdminFeedbackPage() {
  const { showToast } = useRole();
  const [items, setItems] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/feedback", { credentials: "same-origin" });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Unable to load feedback items.");
        return;
      }
      const rows = Array.isArray(body?.items) ? body.items : [];
      setItems(
        rows.map(
          (x: {
            id: string;
            user_role: string;
            category: string;
            message: string;
            status: "OPEN" | "REVIEWED" | "RESOLVED";
            created_at: string;
          }) => ({
            id: x.id,
            role: x.user_role,
            category: x.category,
            message: x.message,
            status: x.status,
            created_at: String(x.created_at).slice(0, 10),
          })
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const resolve = async (id: string) => {
    setError(null);
    try {
      const res = await fetch("/api/v1/admin/feedback", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: "RESOLVED" }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not update feedback status.");
        return;
      }
      setItems((prev) => prev.map((x) => (x.id === id ? { ...x, status: "RESOLVED" } : x)));
      showToast(`Feedback ${id} marked RESOLVED.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)] flex items-center gap-2">
          <MessageSquare className="w-6 h-6 text-[var(--brand)]" />
          Feedback Management
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Tutor and student feedback items backed by <code>feedback_items</code>.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      {loading ? (
        <div className="gk-card p-6 text-center text-xs text-[var(--mid)]">
          Loading feedback…
        </div>
      ) : items.length === 0 ? (
        <div className="gk-card p-6 text-center text-xs text-[var(--mid)]">
          No feedback items submitted yet.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="gk-card p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusBadge variant={item.role === "TUTOR" ? "green" : "blue"}>
                    {item.role}
                  </StatusBadge>
                  <span className="text-sm font-bold text-[var(--dark)]">{item.category}</span>
                  <StatusBadge
                    variant={
                      item.status === "RESOLVED"
                        ? "green"
                        : item.status === "REVIEWED"
                        ? "amber"
                        : "brand"
                    }
                  >
                    {item.status}
                  </StatusBadge>
                </div>
                <span className="text-xs text-[var(--mid)]">{item.created_at}</span>
              </div>
              <p className="text-xs text-[var(--dark3)]">{item.message}</p>
              {item.status !== "RESOLVED" && (
                <button
                  type="button"
                  onClick={() => resolve(item.id)}
                  className="gk-btn-outline text-xs py-1"
                >
                  Mark Resolved
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
