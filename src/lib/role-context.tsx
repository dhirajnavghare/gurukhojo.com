"use client";

import React, { createContext, useContext, useState } from "react";
import { StudentSessionMode, UserRole } from "./types";
import { MOCK_NOTIFICATIONS } from "./mock-data";
import type { NotificationItem } from "./types";

interface RoleContextValue {
  role: UserRole;
  setRole: (role: UserRole) => void;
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
  const [role, setRole] = useState<UserRole>("PUBLIC");
  const [studentSessionMode, setStudentSessionMode] =
    useState<StudentSessionMode>("ANONYMOUS");
  const [notifications, setNotifications] = useState<NotificationItem[]>(
    process.env.NEXT_PUBLIC_USE_MOCK_FALLBACK === "false" ? [] : MOCK_NOTIFICATIONS
  );
  const [toast, setToast] = useState<string | null>(null);

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  return (
    <RoleContext.Provider
      value={{
        role,
        setRole,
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
