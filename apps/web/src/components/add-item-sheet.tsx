"use client";

import type { SchedulingType, TaskPriority } from "@lifeos/core";
import { CalendarPlus, CheckSquare2, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { NewEventInput, NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { toDateInputValue } from "@/lib/dates/calendar";

interface AddItemSheetProps {
  open: boolean;
  initialKind?: "event" | "task";
  onClose(): void;
  onAddEvent(input: NewEventInput): Promise<void>;
  onAddTask(input: NewTaskInput): Promise<void>;
}

function nextHalfHour(date: Date): Date {
  const result = new Date(date);
  result.setSeconds(0, 0);
  result.setMinutes(Math.ceil(result.getMinutes() / 30) * 30);
  if (result.getTime() <= date.getTime()) result.setMinutes(result.getMinutes() + 30);
  return result;
}

function timeInputValue(date: Date): string {
  return `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}`;
}

function localDateTime(date: string, time: string): string {
  return new Date(`${date}T${time}:00`).toISOString();
}

export function AddItemSheet({
  open,
  initialKind = "event",
  onClose,
  onAddEvent,
  onAddTask,
}: AddItemSheetProps) {
  const defaults = useMemo(() => {
    const start = nextHalfHour(new Date());
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return { date: toDateInputValue(start), start: timeInputValue(start), end: timeInputValue(end) };
  }, []);
  const [kind, setKind] = useState<"event" | "task">(initialKind);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [initialKind, onClose, open]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmitting(true);

    try {
      if (kind === "event") {
        const date = String(form.get("date"));
        const start = String(form.get("start"));
        const end = String(form.get("end"));
        const startIso = localDateTime(date, start);
        let endIso = localDateTime(date, end);
        if (new Date(endIso) <= new Date(startIso)) {
          const nextDay = new Date(endIso);
          nextDay.setDate(nextDay.getDate() + 1);
          endIso = nextDay.toISOString();
        }
        const repeats = form.get("repeats") === "weekly";
        await onAddEvent({
          title: String(form.get("title")).trim(),
          start: startIso,
          end: endIso,
          category: String(form.get("category")),
          schedulingType: String(form.get("schedulingType")) as SchedulingType,
          recurrence: repeats
            ? { frequency: "weekly", interval: 1, daysOfWeek: [new Date(startIso).getDay()] }
            : undefined,
          notes: String(form.get("notes") ?? "").trim() || undefined,
        });
      } else {
        const due = String(form.get("due") ?? "");
        const estimate = String(form.get("estimatedMinutes") ?? "");
        await onAddTask({
          title: String(form.get("title")).trim(),
          due: due ? new Date(`${due}T12:00:00`).toISOString() : undefined,
          estimatedMinutes: estimate ? Number(estimate) : undefined,
          priority: String(form.get("priority")) as TaskPriority,
          schedulingType: String(form.get("schedulingType")) as SchedulingType,
          notes: String(form.get("notes") ?? "").trim() || undefined,
        });
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="add-sheet-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow">Add to LifeOS</p>
            <h2 id="add-sheet-title">{kind === "event" ? "New event" : "New task"}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        <div className="kind-switch" aria-label="Item type">
          <button type="button" data-active={kind === "event"} onClick={() => setKind("event")}>
            <CalendarPlus aria-hidden="true" size={17} /> Event
          </button>
          <button type="button" data-active={kind === "task"} onClick={() => setKind("task")}>
            <CheckSquare2 aria-hidden="true" size={17} /> Task
          </button>
        </div>

        <form className="item-form" onSubmit={handleSubmit} key={`${kind}-${open}`}>
          <label className="field field-title">
            <span>Title</span>
            <input name="title" autoFocus required placeholder={kind === "event" ? "Organic chemistry" : "Finish problem set"} />
          </label>

          {kind === "event" ? (
            <>
              <div className="form-row form-row-three">
                <label className="field">
                  <span>Date</span>
                  <input type="date" name="date" defaultValue={defaults.date} required />
                </label>
                <label className="field">
                  <span>Starts</span>
                  <input type="time" name="start" defaultValue={defaults.start} required />
                </label>
                <label className="field">
                  <span>Ends</span>
                  <input type="time" name="end" defaultValue={defaults.end} required />
                </label>
              </div>
              <div className="form-row">
                <label className="field">
                  <span>Repeats</span>
                  <select name="repeats" defaultValue="none">
                    <option value="none">Does not repeat</option>
                    <option value="weekly">Every week</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select name="category" defaultValue="Class">
                    <option>Class</option>
                    <option>Work</option>
                    <option>Appointment</option>
                    <option>Workout</option>
                    <option>Personal</option>
                    <option>Other</option>
                  </select>
                </label>
              </div>
            </>
          ) : (
            <div className="form-row form-row-three">
              <label className="field">
                <span>Due</span>
                <input type="date" name="due" />
              </label>
              <label className="field">
                <span>Estimate</span>
                <select name="estimatedMinutes" defaultValue="">
                  <option value="">No estimate</option>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="45">45 min</option>
                  <option value="60">1 hour</option>
                  <option value="90">1.5 hours</option>
                  <option value="120">2 hours</option>
                </select>
              </label>
              <label className="field">
                <span>Priority</span>
                <select name="priority" defaultValue="normal">
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>
          )}

          <fieldset className="scheduling-type">
            <legend>Scheduling type</legend>
            <label>
              <input type="radio" name="schedulingType" value="fixed" defaultChecked />
              <span><i data-type="fixed" /><strong>Fixed</strong><small>Cannot move</small></span>
            </label>
            <label>
              <input type="radio" name="schedulingType" value="flexible" />
              <span><i data-type="flexible" /><strong>Flexible</strong><small>Can shift</small></span>
            </label>
            <label>
              <input type="radio" name="schedulingType" value="optional" />
              <span><i data-type="optional" /><strong>Optional</strong><small>Skip if full</small></span>
            </label>
          </fieldset>

          <label className="field">
            <span>Notes <small>optional</small></span>
            <textarea name="notes" rows={3} placeholder="Room, context, or anything useful" />
          </label>

          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button-primary" disabled={submitting}>
              {submitting ? "Saving…" : kind === "event" ? "Add event" : "Add task"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
