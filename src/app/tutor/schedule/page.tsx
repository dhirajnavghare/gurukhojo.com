"use client";

import React, { useEffect, useState } from "react";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { MOCK_BUSY_SLOTS } from "@/lib/mock-data";
import { useRole } from "@/lib/role-context";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function TutorSchedulePage() {
  const { showToast } = useRole();
  const [slots, setSlots] = useState(MOCK_BUSY_SLOTS);
  const [day, setDay] = useState(6);
  const [start, setStart] = useState("16:00");
  const [end, setEnd] = useState("18:00");

  useEffect(() => {
    fetch("/api/v1/tutor/busy-slots", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.slots && data.slots.length > 0) {
          setSlots(data.slots);
        }
      })
      .catch(() => {});
  }, []);

  const persistSlots = async (next: typeof slots) => {
    await fetch("/api/v1/tutor/busy-slots", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slots: next }),
    }).catch(() => {});
  };

  const addSlot = () => {
    const next = [
      ...slots,
      { id: `bs-${Date.now()}`, day_of_week: day, slot_start: start, slot_end: end },
    ];
    setSlots(next);
    void persistSlots(next);
    showToast("Busy slot saved — Stage 1 lead engine skips conflicting timings.");
  };

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">
          Granular Busy Schedule
        </h1>
        <p className="text-sm text-[var(--mid)]">
          Block specific days and time windows. The lead matching engine checks <code>tutor_busy_slots</code> before offering a lead (§9.1, §17.4).
        </p>
      </div>

      <div className="gk-card p-5 space-y-4">
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Day</label>
            <select
              className="gk-input text-xs"
              value={day}
              onChange={(e) => setDay(Number(e.target.value))}
            >
              {DAYS.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">Start</label>
            <input
              type="time"
              className="gk-input text-xs"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-[var(--dark3)] block mb-1">End</label>
            <input
              type="time"
              className="gk-input text-xs"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </div>
          <button type="button" onClick={addSlot} className="gk-btn-primary text-xs py-2">
            <Plus className="w-3.5 h-3.5" /> Add Busy Slot
          </button>
        </div>
      </div>

      <div className="gk-card divide-y divide-[var(--border)]">
        {slots.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--mid)]">
            No blocked slots configured. You are eligible across all timings.
          </div>
        ) : (
          slots.map((slot) => (
            <div key={slot.id} className="p-4 flex items-center justify-between text-sm">
              <div className="flex items-center gap-3">
                <CalendarClock className="w-4 h-4 text-[var(--amber)]" />
                <div>
                  <div className="font-semibold text-[var(--dark)]">{DAYS[slot.day_of_week]}</div>
                  <div className="text-xs text-[var(--mid)] font-mono">
                    {slot.slot_start} – {slot.slot_end}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSlots((prev) => prev.filter((s) => s.id !== slot.id));
                  showToast("Busy slot removed");
                }}
                className="p-2 rounded-lg text-[var(--red)] hover:bg-[var(--red-light)] cursor-pointer"
                aria-label="Delete busy slot"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
