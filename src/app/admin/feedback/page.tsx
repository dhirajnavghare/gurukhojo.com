"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MessageSquare } from "lucide-react";
import { humanizeStatus, StatusBadge } from "@/components/StatusBadge";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { useRole } from "@/lib/role-context";

interface FeedbackRow {
  id: string;
  role: string;
  category: string;
  message: string;
  admin_reply: string | null;
  status: "OPEN" | "REVIEWED" | "RESOLVED";
  created_at: string;
}

export default function AdminFeedbackPage() {
  const { showToast } = useRole();
  const [items, setItems] = useState<FeedbackRow[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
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
            admin_reply?: string | null;
            status: "OPEN" | "REVIEWED" | "RESOLVED";
            created_at: string;
          }) => ({
            id: x.id,
            role: x.user_role,
            category: x.category,
            message: x.message,
            admin_reply: x.admin_reply ?? null,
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

  const updateFeedback = async (id: string, nextStatus: "REVIEWED" | "RESOLVED") => {
    setError(null);
    setBusyId(id);
    const reply = (replyDrafts[id] ?? "").trim();
    try {
      const res = await fetch("/api/v1/admin/feedback", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          status: nextStatus,
          ...(reply ? { admin_reply: reply } : {}),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.message || "Could not update feedback status.");
        return;
      }
      setItems((prev) =>
        prev.map((x) =>
          x.id === id
            ? { ...x, status: nextStatus, admin_reply: reply || x.admin_reply }
            : x
        )
      );
      setReplyDrafts((prev) => ({ ...prev, [id]: "" }));
      showToast(`Feedback ${id} marked ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Feedback Management"
        description="Review and resolve tutor and student feedback submitted on the platform."
        breadcrumbs={[
          { label: "Admin Dashboard", href: "/admin" },
          { label: "Feedback" },
        ]}
      />

      {error && (
        <div role="alert" className="rounded-lg bg-[var(--red-light)] border border-[var(--red)]/25 px-3 py-2 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      {loading ? (
        <div className="gk-card p-6 text-center text-xs text-[var(--mid)]">
          Loading feedback…
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<MessageSquare className="w-5 h-5" />}
          title="No feedback items yet"
          description="Submitted tutor and student feedback will appear here for review."
        />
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
                    {humanizeStatus(item.status)}
                  </StatusBadge>
                </div>
                <span className="text-xs text-[var(--mid)]">{item.created_at}</span>
              </div>
              <p className="text-xs text-[var(--dark3)]">{item.message}</p>
              {item.admin_reply && (
                <div className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-xs text-[var(--dark3)]">
                  <strong>Admin reply:</strong> {item.admin_reply}
                </div>
              )}
              {item.status !== "RESOLVED" && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    aria-label={`Admin reply for feedback ${item.id}`}
                    className="gk-input gk-input-sm flex-1 min-w-[200px]"
                    placeholder="Optional admin reply…"
                    maxLength={1000}
                    value={replyDrafts[item.id] ?? ""}
                    onChange={(e) =>
                      setReplyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                  />
                  {item.status === "OPEN" && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void updateFeedback(item.id, "REVIEWED")}
                      className="gk-btn-outline gk-btn-sm"
                    >
                      Mark Reviewed
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => void updateFeedback(item.id, "RESOLVED")}
                    className="gk-btn-primary gk-btn-sm"
                  >
                    Mark Resolved
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
