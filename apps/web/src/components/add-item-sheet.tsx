"use client";

import type { Event, SchedulingType, Task, TaskPriority } from "@lifeos/core";
import { CalendarPlus, CheckSquare2, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  NewEventInput,
  NewTaskInput,
  UpdateTaskInput,
} from "@/lib/hooks/use-lifeos-store";
import { toDateInputValue } from "@/lib/dates/calendar";

interface AddItemSheetProps {
  open: boolean;
  initialKind?: "event" | "task";
  event?: Event | null;
  task?: Task | null;
  onClose(): void;
  onAddEvent(input: NewEventInput): Promise<void>;
  onUpdateEvent(id: string, input: NewEventInput): Promise<void>;
  onAddTask(input: NewTaskInput): Promise<void>;
  onUpdateTask(id: string, input: UpdateTaskInput): Promise<void>;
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
  event: editingEvent = null,
  task: editingTask = null,
  onClose,
  onAddEvent,
  onUpdateEvent,
  onAddTask,
  onUpdateTask,
}: AddItemSheetProps) {
  const defaults = useMemo(() => {
    const start = nextHalfHour(new Date());
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return {
      startDate: toDateInputValue(start),
      startTime: timeInputValue(start),
      endDate: toDateInputValue(end),
      endTime: timeInputValue(end),
    };
  }, []);
  const editing = Boolean(editingEvent || editingTask);
  const resolvedKind = editingEvent ? "event" : editingTask ? "task" : initialKind;
  const [kind, setKind] = useState<"event" | "task">(resolvedKind);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setKind(resolvedKind);
  }, [resolvedKind]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, open]);

  if (!open) return null;

  const eventStart = editingEvent ? new Date(editingEvent.start) : null;
  const eventEnd = editingEvent ? new Date(editingEvent.end) : null;
  const selectedSchedulingType =
    editingEvent?.schedulingType ?? editingTask?.schedulingType ?? "fixed";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSubmitting(true);
    setFormError(null);

    try {
      if (kind === "event") {
        const startIso = localDateTime(
          String(form.get("startDate")),
          String(form.get("startTime")),
        );
        const endIso = localDateTime(
          String(form.get("endDate")),
          String(form.get("endTime")),
        );
        if (new Date(endIso) <= new Date(startIso)) {
          setFormError("Event end must be after its start.");
          return;
        }

        const repeats = form.get("repeats") === "weekly";
        const input: NewEventInput = {
          title: String(form.get("title")).trim(),
          start: startIso,
          end: endIso,
          category: String(form.get("category")),
          schedulingType: String(form.get("schedulingType")) as SchedulingType,
          recurrence: repeats
            ? {
                frequency: "weekly",
                interval: editingEvent?.recurrence?.interval ?? 1,
                daysOfWeek: [new Date(startIso).getDay()],
                until: editingEvent?.recurrence?.until,
              }
            : undefined,
          notes: String(form.get("notes") ?? "").trim() || undefined,
        };

        if (editingEvent) await onUpdateEvent(editingEvent.id, input);
        else await onAddEvent(input);
      } else {
        const due = String(form.get("due") ?? "");
        const estimate = String(form.get("estimatedMinutes") ?? "");
        const baseInput = {
          title: String(form.get("title")).trim(),
          due: due ? new Date(`${due}T12:00:00`).toISOString() : undefined,
          estimatedMinutes: estimate ? Number(estimate) : undefined,
          priority: String(form.get("priority")) as TaskPriority,
          schedulingType: String(form.get("schedulingType")) as SchedulingType,
          notes: String(form.get("notes") ?? "").trim() || undefined,
        };

        if (editingTask) {
          await onUpdateTask(editingTask.id, {
            ...baseInput,
            completed: form.get("completed") === "true",
          });
        } else {
          await onAddTask(baseInput);
        }
      }
      onClose();
    } catch {
      setFormError(`This ${kind} could not be saved. Try again.`);
    } finally {
      setSubmitting(false);
    }
  }

  const title = editingEvent?.title ?? editingTask?.title ?? "";
  const notes = editingEvent?.notes ?? editingTask?.notes ?? "";

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="add-sheet-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow">{editing ? "Manage LifeOS" : "Add to LifeOS"}</p>
            <h2 id="add-sheet-title">
              {editing ? `Edit ${kind}` : kind === "event" ? "New event" : "New task"}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">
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

        <form className="item-form" onSubmit={handleSubmit} key={`${kind}-${editingEvent?.id ?? editingTask?.id ?? "new"}`}>
          <label className="field field-title">
            <span>Title</span>
            <input
              name="title"
              autoFocus
              required
              defaultValue={title}
              placeholder={kind === "event" ? "Organic chemistry" : "Finish problem set"}
            />
          </label>

          {kind === "event" ? (
            <>
              <div className="form-row">
                <label className="field">
                  <span>Start date</span>
                  <input
                    type="date"
                    name="startDate"
                    defaultValue={eventStart ? toDateInputValue(eventStart) : defaults.startDate}
                    required
                  />
                </label>
                <label className="field">
                  <span>Start time</span>
                  <input
                    type="time"
                    name="startTime"
                    defaultValue={eventStart ? timeInputValue(eventStart) : defaults.startTime}
                    required
                  />
                </label>
              </div>
              <div className="form-row">
                <label className="field">
                  <span>End date</span>
                  <input
                    type="date"
                    name="endDate"
                    defaultValue={eventEnd ? toDateInputValue(eventEnd) : defaults.endDate}
                    required
                  />
                </label>
                <label className="field">
                  <span>End time</span>
                  <input
                    type="time"
                    name="endTime"
                    defaultValue={eventEnd ? timeInputValue(eventEnd) : defaults.endTime}
                    required
                  />
                </label>
              </div>
              <div className="form-row">
                <label className="field">
                  <span>Repeats</span>
                  <select name="repeats" defaultValue={editingEvent?.recurrence ? "weekly" : "none"}>
                    <option value="none">Does not repeat</option>
                    <option value="weekly">Every week</option>
                  </select>
                </label>
                <label className="field">
                  <span>Category</span>
                  <select name="category" defaultValue={editingEvent?.category ?? "Class"}>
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
            <>
              <div className="form-row form-row-three">
                <label className="field">
                  <span>Due</span>
                  <input
                    type="date"
                    name="due"
                    defaultValue={editingTask?.due ? toDateInputValue(new Date(editingTask.due)) : ""}
                  />
                </label>
                <label className="field">
                  <span>Estimate</span>
                  <input
                    type="number"
                    min="5"
                    step="5"
                    name="estimatedMinutes"
                    defaultValue={editingTask?.estimatedMinutes ?? ""}
                    placeholder="Minutes"
                  />
                </label>
                <label className="field">
                  <span>Priority</span>
                  <select name="priority" defaultValue={editingTask?.priority ?? "normal"}>
                    <option value="low">Low</option>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                  </select>
                </label>
              </div>
              {editingTask && (
                <label className="field">
                  <span>Completion</span>
                  <select name="completed" defaultValue={String(editingTask.completed)}>
                    <option value="false">Open</option>
                    <option value="true">Completed</option>
                  </select>
                </label>
              )}
            </>
          )}

          <fieldset className="scheduling-type">
            <legend>Scheduling type</legend>
            <label>
              <input
                type="radio"
                name="schedulingType"
                value="fixed"
                defaultChecked={selectedSchedulingType === "fixed"}
              />
              <span><i data-type="fixed" /><strong>Fixed</strong><small>Cannot move</small></span>
            </label>
            <label>
              <input
                type="radio"
                name="schedulingType"
                value="flexible"
                defaultChecked={selectedSchedulingType === "flexible"}
              />
              <span><i data-type="flexible" /><strong>Flexible</strong><small>Can shift</small></span>
            </label>
            <label>
              <input
                type="radio"
                name="schedulingType"
                value="optional"
                defaultChecked={selectedSchedulingType === "optional"}
              />
              <span><i data-type="optional" /><strong>Optional</strong><small>Skip if full</small></span>
            </label>
          </fieldset>

          <label className="field">
            <span>Notes <small>optional</small></span>
            <textarea
              name="notes"
              rows={3}
              defaultValue={notes}
              placeholder="Room, context, or anything useful"
            />
          </label>

          {formError && <p className="form-error" role="alert">{formError}</p>}

          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button-primary" disabled={submitting}>
              {submitting
                ? "Saving…"
                : editing
                  ? `Save ${kind}`
                  : kind === "event"
                    ? "Add event"
                    : "Add task"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
