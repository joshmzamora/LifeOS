"use client";

import type { Event, SchedulingType, Task, TaskPriority } from "@lifeos/core";
import { CalendarPlus, CheckSquare2, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from "react";
import type { NewEventInput, NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { toDateInputValue } from "@/lib/dates/calendar";
import styles from "./item-management.module.css";

interface AddItemSheetProps {
  open: boolean;
  initialKind?: "event" | "task";
  editingEvent?: Event | null;
  editingTask?: Task | null;
  onClose(): void;
  onSaveEvent(input: NewEventInput): Promise<void>;
  onSaveTask(input: NewTaskInput): Promise<void>;
  onDeleteEvent?(): Promise<void>;
  onDeleteTask?(): Promise<void>;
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

const ESTIMATES = [15, 30, 45, 60, 90, 120];

export function AddItemSheet({
  open,
  initialKind = "event",
  editingEvent,
  editingTask,
  onClose,
  onSaveEvent,
  onSaveTask,
  onDeleteEvent,
  onDeleteTask,
}: AddItemSheetProps) {
  const editing = editingEvent ?? editingTask ?? null;
  const editingKind = editingEvent ? "event" : editingTask ? "task" : null;
  const [kind, setKind] = useState<"event" | "task">(editingKind ?? initialKind);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const defaults = useMemo(() => {
    if (editingEvent) {
      const start = new Date(editingEvent.start);
      const end = new Date(editingEvent.end);
      return {
        date: toDateInputValue(start),
        start: timeInputValue(start),
        end: timeInputValue(end),
      };
    }
    const start = nextHalfHour(new Date());
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return { date: toDateInputValue(start), start: timeInputValue(start), end: timeInputValue(end) };
  }, [editingEvent]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting && !deleting) onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [deleting, onClose, open, submitting]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    setFormError(null);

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
        await onSaveEvent({
          title: String(form.get("title")).trim(),
          start: startIso,
          end: endIso,
          category: String(form.get("category")),
          schedulingType: String(form.get("schedulingType")) as SchedulingType,
          recurrence: repeats
            ? {
                ...(editingEvent?.recurrence ?? { frequency: "weekly", interval: 1 }),
                frequency: "weekly",
                daysOfWeek: [new Date(startIso).getDay()],
              }
            : undefined,
          notes: String(form.get("notes") ?? "").trim() || undefined,
        });
      } else {
        const due = String(form.get("due") ?? "");
        const estimate = String(form.get("estimatedMinutes") ?? "");
        await onSaveTask({
          title: String(form.get("title")).trim(),
          due: due ? new Date(`${due}T12:00:00`).toISOString() : undefined,
          estimatedMinutes: estimate ? Number(estimate) : undefined,
          priority: String(form.get("priority")) as TaskPriority,
          schedulingType: String(form.get("schedulingType")) as SchedulingType,
          notes: String(form.get("notes") ?? "").trim() || undefined,
        });
      }
      onClose();
    } catch {
      setFormError(`This ${kind} could not be saved. Try again.`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    const label = editing?.title ?? `this ${kind}`;
    const recurringSuffix = editingEvent?.recurrence ? " and all of its occurrences" : "";
    if (!window.confirm(`Delete “${label}”${recurringSuffix}? This cannot be undone.`)) return;
    const action = kind === "event" ? onDeleteEvent : onDeleteTask;
    if (!action) return;
    setDeleting(true);
    setFormError(null);
    try {
      await action();
      onClose();
    } catch {
      setFormError(`This ${kind} could not be deleted. Try again.`);
    } finally {
      setDeleting(false);
    }
  }

  const currentEvent = kind === "event" ? editingEvent : null;
  const currentTask = kind === "task" ? editingTask : null;
  const currentEstimate = currentTask?.estimatedMinutes;
  const estimateOptions = currentEstimate && !ESTIMATES.includes(currentEstimate)
    ? [...ESTIMATES, currentEstimate].sort((a, b) => a - b)
    : ESTIMATES;
  const busy = submitting || deleting;

  return (
    <div className="sheet-backdrop" onMouseDown={(event: MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && !busy && onClose()}>
      <section className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="add-sheet-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow">{editing ? "Manage LifeOS item" : "Add to LifeOS"}</p>
            <h2 id="add-sheet-title">
              {editing ? `Edit ${kind}` : kind === "event" ? "New event" : "New task"}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={busy}>
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        {!editing && (
          <div className="kind-switch" aria-label="Item type">
            <button type="button" data-active={kind === "event"} onClick={() => setKind("event")}>
              <CalendarPlus aria-hidden="true" size={17} /> Event
            </button>
            <button type="button" data-active={kind === "task"} onClick={() => setKind("task")}>
              <CheckSquare2 aria-hidden="true" size={17} /> Task
            </button>
          </div>
        )}

        <form className="item-form" onSubmit={handleSubmit} key={`${kind}-${editing?.id ?? "new"}`}>
          <label className="field field-title">
            <span>Title</span>
            <input
              name="title"
              autoFocus
              required
              defaultValue={editing?.title ?? ""}
              placeholder={kind === "event" ? "Organic chemistry" : "Finish problem set"}
            />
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
                  <select name="repeats" defaultValue={currentEvent?.recurrence ? "weekly" : "none"}>
                    <option value="none">Does not repeat</option>
                    <option value="weekly">Every week</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select name="category" defaultValue={currentEvent?.category ?? "Class"}>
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
                <input
                  type="date"
                  name="due"
                  defaultValue={currentTask?.due ? toDateInputValue(new Date(currentTask.due)) : ""}
                />
              </label>
              <label className="field">
                <span>Estimate</span>
                <select name="estimatedMinutes" defaultValue={currentEstimate?.toString() ?? ""}>
                  <option value="">No estimate</option>
                  {estimateOptions.map((minutes) => (
                    <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} hour${minutes === 60 ? "" : "s"}`}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Priority</span>
                <select name="priority" defaultValue={currentTask?.priority ?? "normal"}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>
          )}

          <fieldset className="scheduling-type">
            <legend>Scheduling type</legend>
            {(["fixed", "flexible", "optional"] as SchedulingType[]).map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="schedulingType"
                  value={type}
                  defaultChecked={(editing?.schedulingType ?? "fixed") === type}
                />
                <span>
                  <i data-type={type} />
                  <strong>{type[0].toUpperCase() + type.slice(1)}</strong>
                  <small>{type === "fixed" ? "Cannot move" : type === "flexible" ? "Can shift" : "Skip if full"}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="field">
            <span>Notes <small>optional</small></span>
            <textarea
              name="notes"
              rows={3}
              defaultValue={editing?.notes ?? ""}
              placeholder="Room, context, or anything useful"
            />
          </label>

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className="form-actions">
            {editing && (
              <button type="button" className={styles.deleteButton} onClick={() => void handleDelete()} disabled={busy}>
                <Trash2 aria-hidden="true" size={15} /> {deleting ? "Deleting…" : "Delete"}
              </button>
            )}
            <span className={styles.spacer} />
            <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" className="button-primary" disabled={busy}>
              {submitting ? "Saving…" : editing ? `Save ${kind}` : kind === "event" ? "Add event" : "Add task"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
