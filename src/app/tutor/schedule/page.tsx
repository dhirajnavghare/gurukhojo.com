"use client";

import React, { useEffect, useState } from "react";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { useRole } from "@/lib/role-context";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";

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
      <PageHeader
        title="Granular Busy Schedule"
        description="Block specific days and time windows. Lead matching skips conflicting student timings automatically."
        breadcrumbs={[
          { label: "Tutor Dashboard", href: "/tutor" },
          { label: "Busy Schedule" },
        ]}
      />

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
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--border)]">
          <span className="text-xs font-semibold text-[var(--mid)]">Quick presets:</span>
          {[
            { label: "Sunday morning (09:00–12:00)", day: 0, start: "09:00", end: "12:00" },
            { label: "Saturday afternoon (14:00–17:00)", day: 6, start: "14:00", end: "17:00" },
            { label: "Monday evening (18:00–20:00)", day: 1, start: "18:00", end: "20:00" },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setDay(preset.day);
                setStart(preset.start);
                setEnd(preset.end);
              }}
              className="px-2.5 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-medium text-[var(--dark3)] hover:border-[var(--brand)] hover:text-[var(--brand)] cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="gk-card divide-y divide-[var(--border)]">
        {loading ? (
          <div className="p-8 text-center text-sm text-[var(--mid)]">Loading schedule…</div>
        ) : slots.length === 0 ? (
          <div className="p-4">
            <EmptyState
              icon={<CalendarClock className="w-5 h-5" />}
              title="No blocked time slots"
              description="You are currently eligible for enquiries across all timings. Use a quick preset or pick a time window above to block hours."
            />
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
