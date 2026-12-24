"use client";

import type { Event, SchedulingType, Task } from "@lifeos/core";
import { CalendarPlus, CheckSquare2, Trash2, X } from "lucide-react";
import type { FormEvent, MouseEvent } from "react";
import { toDateInputValue } from "@/lib/dates/calendar";
import { todoDueTime } from "@/lib/todos/simple-todo-model";
import {
  draftHas,
  draftString,
  type FormDraft,
} from "@/lib/pwa/editor-recovery";
import { itemManagementStyles as styles } from "@/components/lifeos-style-classes";

const ESTIMATES = [15, 30, 45, 60, 90, 120, 180, 240];

interface ItemDetailsFormProps {
  kind: "event" | "task";
  editingEvent?: Event | null;
  editingTask?: Task | null;
  initialDate?: Date;
  defaults: {
    date: string;
    start: string;
    end: string;
  };
  draft: FormDraft | null;
  /** Closing would throw text away. */
  hasText: boolean;
  draftVersion: number;
  fallbackSchedulingType: SchedulingType;
  busy: boolean;
  deleteConfirmationOpen: boolean;
  formError: string | null;
  submitting: boolean;
  canDelete: boolean;
  onClose(): void;
  onSelectKind(kind: "event" | "task"): void;
  onPersistDraft(form: HTMLFormElement): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  onRequestDelete(): void;
}

export function ItemDetailsForm({
  kind,
  editingEvent,
  editingTask,
  initialDate,
  defaults,
  draft,
  hasText,
  draftVersion,
  fallbackSchedulingType,
  busy,
  deleteConfirmationOpen,
  formError,
  submitting,
  canDelete,
  onClose,
  onSelectKind,
  onPersistDraft,
  onSubmit,
  onRequestDelete,
}: ItemDetailsFormProps) {
  const editing = editingEvent ?? editingTask ?? null;
  const currentEvent = kind === "event" ? editingEvent : null;
  const currentTask = kind === "task" ? editingTask : null;
  const currentEstimate = currentTask?.estimatedMinutes;
  const estimateOptions = currentEstimate && !ESTIMATES.includes(currentEstimate)
    ? [...ESTIMATES, currentEstimate].sort((a, b) => a - b)
    : ESTIMATES;
  const selectedSchedulingType = draftString(draft, "schedulingType", fallbackSchedulingType);

  return (
    <div className="sheet-backdrop" onMouseDown={(event: MouseEvent<HTMLDivElement>) => event.target === event.currentTarget && !busy && !deleteConfirmationOpen && onClose()}>
      <section className="add-sheet" data-editor-kind={kind} data-editor-stage="details" data-sheet-edited={hasText ? "" : undefined} role="dialog" aria-modal="true" aria-labelledby="add-sheet-title" tabIndex={-1}>
        <header className="sheet-header">
          <div>
            <p className="eyebrow">{editing ? "Manage Pod item" : "Add to Pod"}</p>
            <h2 id="add-sheet-title">
              {editing ? `Edit ${kind}` : kind === "event" ? "New event" : "New task"}
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" disabled={busy || deleteConfirmationOpen}>
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        {!editing && (
          <div className="kind-switch" aria-label="Item type">
            <button type="button" aria-pressed={kind === "event"} onClick={() => onSelectKind("event")}>
              <CalendarPlus aria-hidden="true" size={17} /> Event
            </button>
            <button type="button" aria-pressed={kind === "task"} onClick={() => onSelectKind("task")}>
              <CheckSquare2 aria-hidden="true" size={17} /> Task
            </button>
          </div>
        )}

        <form
          className="item-form"
          onSubmit={onSubmit}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") event.currentTarget.requestSubmit();
          }}
          onChange={(event) => onPersistDraft(event.currentTarget)}
          noValidate
          key={`${kind}-${editing?.id ?? "new"}-${draftVersion}`}
        >
          <label className="field field-title">
            <span>Title</span>
            <input
              name="title"
              required
              defaultValue={draftString(draft, "title", editing?.title ?? "")}
              placeholder={kind === "event" ? "Event title" : "Task title"}
            />
          </label>

          {kind === "event" ? (
            <div className="form-row form-row-three">
              <label className="field">
                <span>Date</span>
                <input type="date" name="date" defaultValue={draftString(draft, "date", defaults.date)} required />
              </label>
              <label className="field">
                <span>Starts</span>
                <input type="time" name="start" defaultValue={draftString(draft, "start", defaults.start)} required />
              </label>
              <label className="field">
                <span>Ends</span>
                <input type="time" name="end" defaultValue={draftString(draft, "end", defaults.end)} required />
              </label>
            </div>
          ) : (
            <div className="form-row form-row-three">
              <label className="field">
                <span>Due</span>
                <input
                  type="date"
                  name="due"
                  defaultValue={draftString(draft, "due", currentTask && todoDueTime(currentTask) !== null ? toDateInputValue(new Date(todoDueTime(currentTask)!)) : initialDate ? defaults.date : "")}
                />
              </label>
              <label className="field">
                <span>Estimate</span>
                <select name="estimatedMinutes" defaultValue={draftString(draft, "estimatedMinutes", currentEstimate?.toString() ?? "")}>
                  <option value="">No estimate</option>
                  {estimateOptions.map((minutes) => (
                    <option key={minutes} value={minutes}>{minutes < 60 ? `${minutes} min` : `${minutes / 60} hour${minutes === 60 ? "" : "s"}`}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Priority</span>
                <select name="priority" defaultValue={draftString(draft, "priority", currentTask?.priority ?? "normal")}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </label>
            </div>
          )}

          {!editing && kind === "task" && (
            <label className={styles.planOption} data-task-plan="true">
              <input type="checkbox" name="planNow" defaultChecked={draftHas(draft, "planNow", true)} />
              <span>
                <strong>Find time for this task</strong>
                <small>Pod will show where it fits before saving anything.</small>
              </span>
            </label>
          )}

          <details className="item-options">
            <summary>More options</summary>
            <div className="item-options-content">
              {kind === "event" && (
                <div className="form-row">
                  <label className="field">
                    <span>Repeats</span>
                    <select name="repeats" defaultValue={draftString(draft, "repeats", currentEvent?.recurrence ? "weekly" : "none")}>
                      <option value="none">Does not repeat</option>
                      <option value="weekly">Every week</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Category</span>
                    <select name="category" defaultValue={draftString(draft, "category", currentEvent?.category ?? "")}>
                      <option value="" aria-label="No category" />
                      <option>Class</option>
                      <option>Work</option>
                      <option>Appointment</option>
                      <option>Workout</option>
                      <option>Personal</option>
                      <option>Other</option>
                    </select>
                  </label>
                </div>
              )}

              <fieldset className="scheduling-type">
                <legend>How flexible is it?</legend>
                {(["fixed", "flexible", "optional"] as SchedulingType[]).map((type) => (
                  <label key={type}>
                    <input
                      type="radio"
                      name="schedulingType"
                      value={type}
                      defaultChecked={selectedSchedulingType === type}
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
                  defaultValue={draftString(draft, "notes", editing?.notes ?? "")}
                  placeholder="Anything Pod should remember about this?"
                />
              </label>
            </div>
          </details>

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className="form-actions">
            {editing && canDelete && (
              <button className={styles.deleteButton} type="button" onClick={onRequestDelete} disabled={busy}>
                <Trash2 aria-hidden="true" size={15} /> Delete
              </button>
            )}
            <span className={styles.spacer} />
            <button className="button-secondary" type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="button-primary" type="submit" disabled={busy}>
              {submitting ? "Checking…" : editing ? "Review update" : kind === "event" ? "Review event" : "Review task"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
