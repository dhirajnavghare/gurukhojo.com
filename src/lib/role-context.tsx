"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { StudentSessionMode, UserRole } from "./types";
import { MOCK_NOTIFICATIONS } from "./mock-data";
import type { NotificationItem } from "./types";

const SESSION_HINT_KEY = "gk_has_session";
const WORKSPACE_PREFIXES = ["/admin", "/staff", "/agency", "/tutor", "/student"];
const VALID_ROLES = new Set<UserRole>([
  "PUBLIC",
  "STUDENT",
  "TUTOR",
  "AGENCY_ADMIN",
  "STAFF",
  "MAIN_ADMIN",
]);

function isWorkspacePath(pathname: string): boolean {
  return WORKSPACE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

interface RoleContextValue {
  role: UserRole;
  setRole: (role: UserRole) => void;
  userName: string | null;
  sessionLoaded: boolean;
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
  studentSessionMode: StudentSessionMode;
  setStudentSessionMode: (mode: StudentSessionMode) => void;
  notifications: NotificationItem[];
  markAllRead: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
}

const RoleContext = createContext<RoleContextValue | null>(null);

export const ROLE_META: Record<
  UserRole,
  { label: string; color: string; homePath: string; userName: string; initials: string }
> = {
  PUBLIC: {
    label: "Public Browser",
    color: "#78716C",
    homePath: "/",
    userName: "Guest Visitor",
    initials: "G",
  },
  STUDENT: {
    label: "Student",
    color: "#1D4ED8",
    homePath: "/student",
    userName: "Aarav Mehta",
    initials: "AM",
  },
  TUTOR: {
    label: "Tutor",
    color: "#0F6E56",
    homePath: "/tutor",
    userName: "Priya Sharma",
    initials: "PS",
  },
  AGENCY_ADMIN: {
    label: "Agency Admin",
    color: "#6D28D9",
    homePath: "/agency",
    userName: "Bright Minds",
    initials: "BM",
  },
  STAFF: {
    label: "Platform Staff",
    color: "#B45309",
    homePath: "/staff",
    userName: "Neha Kulkarni",
    initials: "NK",
  },
  MAIN_ADMIN: {
    label: "Main Admin",
    color: "#B84400",
    homePath: "/admin",
    userName: "Dhiraj (Admin)",
    initials: "MA",
  },
};

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isMockMode = process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "true";
  const [role, setRoleState] = useState<UserRole>("PUBLIC");
  const [userName, setUserName] = useState<string | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState<boolean>(isMockMode);
  const [studentSessionMode, setStudentSessionMode] =
    useState<StudentSessionMode>("ANONYMOUS");
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    isMockMode ? MOCK_NOTIFICATIONS : []
  );
  const [toast, setToast] = useState<string | null>(null);

  const setRole = useCallback((next: UserRole) => {
    setRoleState(next);
    try {
      if (next === "PUBLIC") localStorage.removeItem(SESSION_HINT_KEY);
      else localStorage.setItem(SESSION_HINT_KEY, "1");
    } catch {
      // ignore storage errors
    }
    if (next === "PUBLIC") {
      setUserName(null);
      if (!isMockMode) setNotifications([]);
    }
  }, [isMockMode]);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/auth/session", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.status === 401 || res.status === 403) {
        setRole("PUBLIC");
        setSessionLoaded(true);
        return;
      }
      if (!res.ok) {
        setSessionLoaded(true);
        return;
      }
      const data = (await res.json()) as {
        role?: string;
        full_name?: string | null;
        email?: string | null;
      };
      const serverRole = data.role as UserRole | undefined;
      if (serverRole && VALID_ROLES.has(serverRole)) {
        setRole(serverRole);
        setUserName(data.full_name?.trim() || data.email?.trim() || null);
      }
      const nRes = await fetch("/api/v1/notifications", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (nRes.ok) {
        const nData = (await nRes.json()) as {
          notifications?: Array<{
            id: string;
            title: string;
            body: string;
            type: NotificationItem["type"];
            is_read: boolean | number;
            created_at: string;
          }>;
        };
        setNotifications(
          (nData.notifications ?? []).map((n) => ({
            id: n.id,
            title: n.title,
            body: n.body,
            type: n.type,
            is_read: Boolean(n.is_read),
            created_at: n.created_at
              ? new Date(n.created_at).toLocaleString("en-IN", {
                  dateStyle: "short",
                  timeStyle: "short",
                })
              : "",
          }))
        );
      }
    } catch {
      // ignore transient network failure; keep existing state
    } finally {
      setSessionLoaded(true);
    }
  }, [setRole]);

  useEffect(() => {
    if (isMockMode) return;
    let hasHint = false;
    try {
      hasHint = localStorage.getItem(SESSION_HINT_KEY) === "1";
    } catch {
      hasHint = false;
    }
    if (isWorkspacePath(pathname) || hasHint) {
      void refreshSession();
    } else {
      setSessionLoaded(true);
    }
  }, [isMockMode, pathname, refreshSession]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    if (!isMockMode && role !== "PUBLIC") {
      void fetch("/api/v1/notifications", {
        method: "PATCH",
        credentials: "same-origin",
      }).catch(() => {});
    }
  }, [isMockMode, role]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // proceed clearing client state even if offline
    }
    setRole("PUBLIC");
    setStudentSessionMode("ANONYMOUS");
    setNotifications(isMockMode ? MOCK_NOTIFICATIONS : []);
    showToast("Signed out.");
  }, [isMockMode, setRole, showToast]);

  return (
    <RoleContext.Provider
      value={{
        role,
        setRole,
        userName,
        sessionLoaded,
        refreshSession,
        signOut,
        studentSessionMode,
        setStudentSessionMode,
        notifications,
        markAllRead,
        toast,
        showToast,
      }}
    >
      {children}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-[100] rounded-lg bg-[#1C1917] px-4 py-2.5 text-sm font-medium text-white shadow-lg border border-white/10"
        >
          {toast}
        </div>
      )}
    </RoleContext.Provider>
  );
}

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used inside RoleProvider");
  return ctx;
}
