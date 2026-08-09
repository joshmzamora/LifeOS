"use client";

import type { Routine, SchedulingType } from "@lifeos/core";
import { Repeat2, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { NewRoutineInput } from "@/lib/hooks/use-lifeos-store";
import styles from "./routine-management.module.css";

interface RoutineSheetProps {
  open: boolean;
  routine?: Routine | null;
  onClose(): void;
  onSave(input: NewRoutineInput): Promise<void>;
}

const DAYS = [
  { value: 0, short: "Sun", long: "Sunday" },
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
];

export function RoutineSheet({ open, routine, onClose, onSave }: RoutineSheetProps) {
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, open]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const daysOfWeek = form.getAll("daysOfWeek").map((value) => Number(value));
    const preferredStart = String(form.get("preferredStart"));
    const preferredEnd = String(form.get("preferredEnd"));

    if (daysOfWeek.length === 0) {
      setFormError("Choose at least one day for this routine.");
      return;
    }
    if (preferredEnd <= preferredStart) {
      setFormError("Preferred end time must be after the start time.");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      await onSave({
        title: String(form.get("title")).trim(),
        active: form.get("active") === "on",
        daysOfWeek,
        preferredWindow: { start: preferredStart, end: preferredEnd },
        estimatedMinutes: Number(form.get("estimatedMinutes")),
        schedulingType: String(form.get("schedulingType")) as SchedulingType,
        notes: String(form.get("notes") ?? "").trim() || undefined,
      });
      onClose();
    } catch {
      setFormError("This routine could not be saved. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const selectedDays = new Set(routine?.daysOfWeek ?? [1, 2, 3, 4, 5]);

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="add-sheet" role="dialog" aria-modal="true" aria-labelledby="routine-sheet-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow">Routine</p>
            <h2 id="routine-sheet-title">{routine ? "Edit routine" : "New routine"}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close routine editor">
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        <form className="item-form" onSubmit={handleSubmit} key={routine?.id ?? "new-routine"}>
          <label className="field field-title">
            <span>Title</span>
            <input
              name="title"
              autoFocus
              required
              defaultValue={routine?.title ?? ""}
              placeholder="Morning reset"
            />
          </label>

          <label className={styles.activeToggle}>
            <input type="checkbox" name="active" defaultChecked={routine?.active ?? true} />
            <span>
              <strong>Active</strong>
              <small>Only active routines are considered by Plan My Day.</small>
            </span>
          </label>

          <fieldset className={styles.days}>
            <legend>Days of week</legend>
            <div>
              {DAYS.map((day) => (
                <label key={day.value} title={day.long}>
                  <input
                    type="checkbox"
                    name="daysOfWeek"
                    value={day.value}
                    defaultChecked={selectedDays.has(day.value)}
                  />
                  <span>{day.short}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="form-row form-row-three">
            <label className="field">
              <span>Preferred start</span>
              <input
                type="time"
                name="preferredStart"
                defaultValue={routine?.preferredWindow.start ?? "07:00"}
                required
              />
            </label>
            <label className="field">
              <span>Preferred end</span>
              <input
                type="time"
                name="preferredEnd"
                defaultValue={routine?.preferredWindow.end ?? "08:00"}
                required
              />
            </label>
            <label className="field">
              <span>Estimate</span>
              <select name="estimatedMinutes" defaultValue={String(routine?.estimatedMinutes ?? 30)}>
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="45">45 min</option>
                <option value="60">1 hour</option>
                <option value="90">1.5 hours</option>
                <option value="120">2 hours</option>
              </select>
            </label>
          </div>

          <fieldset className="scheduling-type">
            <legend>Scheduling type</legend>
            {(["fixed", "flexible", "optional"] as SchedulingType[]).map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="schedulingType"
                  value={type}
                  defaultChecked={(routine?.schedulingType ?? "fixed") === type}
                />
                <span>
                  <i data-type={type} />
                  <strong>{type[0].toUpperCase() + type.slice(1)}</strong>
                  <small>
                    {type === "fixed" ? "Use preferred window" : type === "flexible" ? "Can shift" : "Skip if full"}
                  </small>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="field">
            <span>Notes <small>optional</small></span>
            <textarea
              name="notes"
              rows={3}
              defaultValue={routine?.notes ?? ""}
              placeholder="Context or instructions for this routine"
            />
          </label>

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="button-primary" disabled={submitting}>
              <Repeat2 aria-hidden="true" size={16} />
              {submitting ? "Saving…" : routine ? "Save routine" : "Add routine"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
