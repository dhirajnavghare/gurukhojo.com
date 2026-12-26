"use client";

import React, { useEffect, useState } from "react";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { useRole } from "@/lib/role-context";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

interface SlotItem {
  id: string;
  day_of_week: number | null;
  slot_start: string;
  slot_end: string;
}

export default function TutorSchedulePage() {
  const { showToast } = useRole();
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState(6);
  const [start, setStart] = useState("16:00");
  const [end, setEnd] = useState("18:00");

  useEffect(() => {
    fetch("/api/v1/tutor/busy-slots", { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) {
          const errData = (await r.json().catch(() => ({}))) as { message?: string };
          setError(errData.message || "Could not load busy slots.");
          return;
        }
        const data = (await r.json()) as { slots?: SlotItem[] };
        setSlots(Array.isArray(data.slots) ? data.slots : []);
      })
      .catch(() => setError("Network error loading busy schedule."))
      .finally(() => setLoading(false));
  }, []);

  const persistSlots = async (next: SlotItem[], successMsg: string) => {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/v1/tutor/busy-slots", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slots: next }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { message?: string };
        setError(errData.message || "Could not save busy schedule.");
        return false;
      }
      setSlots(next);
      showToast(successMsg);
      return true;
    } catch {
      setError("Network error saving busy schedule.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addSlot = () => {
    if (start >= end) {
      setError("Start time must be earlier than end time.");
      return;
    }
    const next = [
      ...slots,
      { id: `bs-${Date.now()}`, day_of_week: day, slot_start: start, slot_end: end },
    ];
    void persistSlots(next, "Busy slot saved — matching skips conflicting timings.");
  };

  const removeSlot = (id: string) => {
    const next = slots.filter((s) => s.id !== id);
    void persistSlots(next, "Busy slot removed and saved.");
  };

  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[var(--dark)]">Granular Busy Schedule</h1>
        <p className="text-sm text-[var(--mid)]">
          Block specific days and time windows. Lead matching skips conflicting student timings automatically.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-[var(--red-light)] border border-[var(--red)]/25 px-4 py-3 text-xs text-[var(--red)] font-medium">
          {error}
        </div>
      )}

      <div className="gk-card p-5 space-y-4">
        <div className="grid sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="slot-day" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Day</label>
            <select id="slot-day" className="gk-input text-xs" value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="slot-start" className="text-xs font-semibold text-[var(--dark3)] block mb-1">Start</label>
            <input id="slot-start" type="time" className="gk-input text-xs" value={start} onChange={(e) => setStart(e.target.value)} />
          </div>
          <div>
            <label htmlFor="slot-end" className="text-xs font-semibold text-[var(--dark3)] block mb-1">End</label>
            <input id="slot-end" type="time" className="gk-input text-xs" value={end} onChange={(e) => setEnd(e.target.value)} />
          </div>
          <button type="button" disabled={saving || loading} onClick={addSlot} className="gk-btn-primary text-xs py-2">
            <Plus className="w-3.5 h-3.5" /> {saving ? "Saving…" : "Add Busy Slot"}
          </button>
        </div>
      </div>

      <div className="gk-card divide-y divide-[var(--border)]">
        {loading ? (
          <div className="p-8 text-center text-xs text-[var(--mid)]">Loading schedule…</div>
        ) : slots.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--mid)]">
            No blocked slots configured. You are eligible across all timings.
          </div>
        ) : (
          slots.map((slot) => (
            <div key={slot.id} data-testid="busy-slot-row" className="p-4 flex items-center justify-between text-sm">
              <div className="flex items-center gap-3">
                <CalendarClock className="w-4 h-4 text-[var(--amber)]" />
                <div>
                  <div className="font-semibold text-[var(--dark)]">
                    {slot.day_of_week === null ? "Every day" : DAYS[slot.day_of_week]}
                  </div>
                  <div className="text-xs text-[var(--mid)] font-mono">
                    {slot.slot_start.slice(0, 5)} – {slot.slot_end.slice(0, 5)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={() => removeSlot(slot.id)}
                className="p-2 rounded-lg text-[var(--red)] hover:bg-[var(--red-light)] cursor-pointer disabled:opacity-50"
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
