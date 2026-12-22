"use client";

import type { Routine, SchedulingType } from "@lifeos/core";
import { Repeat2, Sparkles, X } from "lucide-react";
import type { FormEvent } from "react";
import {
  draftHas,
  draftString,
  draftStrings,
  type FormDraft,
} from "@/lib/pwa/editor-recovery";
import { routineManagementStyles as styles } from "@/components/lifeos-style-classes";

const DAYS = [
  { value: 0, short: "Sun", long: "Sunday" },
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
];

interface RoutineDetailsFormProps {
  routine?: Routine | null;
  draft: FormDraft | null;
  draftVersion: number;
  submitting: boolean;
  formError: string | null;
  onClose(): void;
  onPersistDraft(form: HTMLFormElement): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
}

export function RoutineDetailsForm({
  routine,
  draft,
  draftVersion,
  submitting,
  formError,
  onClose,
  onPersistDraft,
  onSubmit,
}: RoutineDetailsFormProps) {
  const fallbackDays = (routine?.daysOfWeek ?? [1, 2, 3, 4, 5]).map(String);
  const selectedDays = new Set((draft ? draftStrings(draft, "daysOfWeek", []) : fallbackDays).map(Number));
  const selectedSchedulingType = draftString(draft, "schedulingType", routine?.schedulingType ?? "fixed");
  const adaptiveDefault = draftHas(draft, "adaptiveEnabled", Boolean(routine?.adaptive));
  const preferredDayDefaults = new Set(
    (draft ? draftStrings(draft, "preferredDays", []) : (routine?.adaptive?.preferredDays ?? []).map(String)).map(Number),
  );
  const avoidDayDefaults = new Set(
    (draft ? draftStrings(draft, "avoidDays", []) : (routine?.adaptive?.avoidDays ?? []).map(String)).map(Number),
  );

  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !submitting && onClose()}>
      <section className="add-sheet" data-sheet-edited={draft ? "" : undefined} role="dialog" aria-modal="true" aria-labelledby="routine-sheet-title">
        <header className="sheet-header">
          <div>
            <p className="eyebrow">Routine</p>
            <h2 id="routine-sheet-title">{routine ? "Edit routine" : "New routine"}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close routine editor" disabled={submitting}>
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        <form
          className="item-form"
          onSubmit={onSubmit}
          onChange={(event) => onPersistDraft(event.currentTarget)}
          noValidate
          key={`${routine?.id ?? "new-routine"}-${draftVersion}`}
        >
          <label className="field field-title">
            <span>Title</span>
            <input name="title" autoFocus required defaultValue={draftString(draft, "title", routine?.title ?? "")} placeholder="Upper body workout" />
          </label>

          <label className={styles.activeToggle}>
            <input type="checkbox" name="active" defaultChecked={draftHas(draft, "active", routine?.active ?? true)} />
            <span><strong>Active</strong><small>Only active routines are considered by Plan My Day.</small></span>
          </label>

          <fieldset className={styles.days}>
            <legend>Eligible days</legend>
            <div>
              {DAYS.map((day) => (
                <label key={day.value} title={day.long}>
                  <input type="checkbox" name="daysOfWeek" value={day.value} defaultChecked={selectedDays.has(day.value)} />
                  <span>{day.short}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="form-row form-row-three">
            <label className="field"><span>Preferred start</span><input type="time" name="preferredStart" defaultValue={draftString(draft, "preferredStart", routine?.preferredWindow.start ?? "07:00")} required /></label>
            <label className="field"><span>Preferred end</span><input type="time" name="preferredEnd" defaultValue={draftString(draft, "preferredEnd", routine?.preferredWindow.end ?? "08:00")} required /></label>
            <label className="field"><span>Estimate</span><input type="number" inputMode="numeric" name="estimatedMinutes" min={5} step={5} defaultValue={draftString(draft, "estimatedMinutes", String(routine?.estimatedMinutes ?? 30))} required /></label>
          </div>

          <fieldset className="scheduling-type">
            <legend>Scheduling type</legend>
            {(["fixed", "flexible", "optional"] as SchedulingType[]).map((type) => (
              <label key={type}>
                <input type="radio" name="schedulingType" value={type} defaultChecked={selectedSchedulingType === type} />
                <span>
                  <i data-type={type} />
                  <strong>{type.charAt(0).toUpperCase() + type.slice(1)}</strong>
                  <small>{type === "fixed" ? "Use preferred window" : type === "flexible" ? "Can shift" : "Skip if full"}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <section className={styles.adaptivePanel} aria-labelledby="adaptive-routine-title">
            <label className={styles.activeToggle}>
              <input type="checkbox" name="adaptiveEnabled" defaultChecked={adaptiveDefault} />
              <span>
                <strong id="adaptive-routine-title"><Sparkles aria-hidden="true" size={14} /> Smart weekly placement</strong>
                <small>Use a weekly target and recovery spacing instead of treating every eligible day as required.</small>
              </span>
            </label>

            <div className={styles.adaptiveFields}>
              <div className="form-row">
                <label className="field"><span>Target per week</span><input type="number" inputMode="numeric" name="timesPerWeek" min={1} max={7} step={1} defaultValue={draftString(draft, "timesPerWeek", String(routine?.adaptive?.timesPerWeek ?? 3))} /></label>
                <label className="field"><span>Recovery hours</span><input type="number" inputMode="numeric" name="recoveryHours" min={0} max={168} step={1} defaultValue={draftString(draft, "recoveryHours", String(routine?.adaptive?.recoveryHours ?? 24))} /></label>
              </div>

              <fieldset className={styles.days}>
                <legend>Prefer these days</legend>
                <div>
                  {DAYS.map((day) => (
                    <label key={`preferred-${day.value}`} title={`Prefer ${day.long}`}>
                      <input type="checkbox" name="preferredDays" value={day.value} defaultChecked={preferredDayDefaults.has(day.value)} />
                      <span>{day.short}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset className={`${styles.days} ${styles.avoidDays}`}>
                <legend>Avoid these days</legend>
                <div>
                  {DAYS.map((day) => (
                    <label key={`avoid-${day.value}`} title={`Avoid ${day.long}`}>
                      <input type="checkbox" name="avoidDays" value={day.value} defaultChecked={avoidDayDefaults.has(day.value)} />
                      <span>{day.short}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </section>

          <label className="field">
            <span>Notes <small>optional</small></span>
            <textarea name="notes" rows={3} defaultValue={draftString(draft, "notes", routine?.notes ?? "")} placeholder="Context or instructions for this routine" />
          </label>

          {formError && <p className={styles.formError} role="alert">{formError}</p>}

          <div className="form-actions">
            <button type="button" className="button-secondary" onClick={onClose} disabled={submitting}>Cancel</button>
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
