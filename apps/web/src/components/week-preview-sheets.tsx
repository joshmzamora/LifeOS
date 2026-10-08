"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Check, Pencil, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ModalSheet } from "./modal-sheet";
import { displayDate } from "@/lib/dates/display-date";
import { formatTime, toDateInputValue } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { isClassEvent, type CalendarEventEntry } from "@/lib/planning/week-view-data";
import {
  classTaskCalendarLabel,
  sameCourse,
  taskClassTitle,
} from "@/lib/planning/week-view-presentation";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

interface WeekUpcomingPreviewSheetProps {
  event: UtdEventCandidate;
  timeFormat: LifeOSPreferences["timeFormat"];
  error: string | null;
  addingEventId: string | null;
  canAdd: boolean;
  onClose(): void;
  onAdd(event: UtdEventCandidate): Promise<void>;
}

export function WeekUpcomingPreviewSheet({
  event,
  timeFormat,
  error,
  addingEventId,
  canAdd,
  onClose,
  onAdd,
}: WeekUpcomingPreviewSheetProps) {
  return (
    <ModalSheet className={styles.upcomingPreviewSheet} label={event.title} onClose={onClose} busy={Boolean(addingEventId)}>
      <div className={styles.upcomingPreview}>
        <header>
          <div>
            <span>Upcoming event</span>
            <h2>{event.title}</h2>
          </div>
          <button type="button" aria-label="Close upcoming event" onClick={onClose} disabled={Boolean(addingEventId)}><X aria-hidden="true" size={16} /></button>
        </header>
        <div className={styles.upcomingPreviewWhen}>
          <strong>{new Date(event.start).toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" })}</strong>
          <span>{event.allDay ? "All day" : `${formatTime(new Date(event.start), timeFormat)}–${formatTime(new Date(event.end), timeFormat)}`}</span>
          {event.location && <span>{event.location}</span>}
        </div>
        {error && <p role="alert">{error}</p>}
        <button type="button" className={styles.upcomingPreviewAdd} onClick={() => void onAdd(event)} disabled={!canAdd || Boolean(addingEventId)}>
          <Plus aria-hidden="true" size={14} /> {addingEventId === event.externalId ? "Adding…" : "Add to Calendar"}
        </button>
      </div>
    </ModalSheet>
  );
}

interface WeekEventPreviewSheetProps {
  entry: CalendarEventEntry;
  openTasks: LifeOSSnapshot["tasks"];
  now: Date;
  timeFormat: LifeOSPreferences["timeFormat"];
  savingTaskId: string | null;
  onCreateClassTask?(classTitle: string, taskTitle: string, dueDate?: string): Promise<void>;
  canToggleTask: boolean;
  onCompleteTask(id: string): Promise<void>;
  onEditTask?(id: string): void;
  onOpenTasks?(): void;
  canRescheduleEvent: boolean;
  onEditEvent(id: string): void;
  onClose(): void;
}

export function WeekEventPreviewSheet({
  entry,
  openTasks,
  now,
  timeFormat,
  savingTaskId,
  onCreateClassTask,
  canToggleTask,
  onCompleteTask,
  onEditTask,
  onOpenTasks,
  canRescheduleEvent,
  onEditEvent,
  onClose,
}: WeekEventPreviewSheetProps) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const classTaskInput = useRef<HTMLInputElement | null>(null);
  const classEvent = isClassEvent(entry);

  const classTasks = useMemo(() => {
    if (!classEvent) return [];
    return openTasks.filter((task) => {
      const linkedClass = taskClassTitle(task);
      return Boolean(linkedClass && sameCourse(linkedClass, entry.title));
    });
  }, [classEvent, entry.title, openTasks]);

  useEffect(() => {
    if (!classEvent) return;
    const frame = window.requestAnimationFrame(() => {
      classTaskInput.current?.focus({ preventScroll: true });
      classTaskInput.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [classEvent, entry.key]);

  async function submitClassTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!classEvent || !onCreateClassTask || saving) return;
    const form = new FormData(event.currentTarget);
    const taskTitle = String(form.get("classTaskTitle") ?? "").trim();
    const dueDate = String(form.get("classTaskDue") ?? "").trim() || toDateInputValue(entry.start);
    if (!taskTitle) {
      setError("Enter the assignment or thing you need to do.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onCreateClassTask(entry.title, taskTitle, dueDate);
      onClose();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "LifeOS could not add that class task.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalSheet
      className={`week-native-event-preview ${classEvent ? "week-native-class-preview" : ""}`}
      label={`${entry.title} event details`}
      onClose={onClose}
      busy={saving}
    >
      <div className="week-native-event-preview-head">
        <span data-type={entry.schedulingType} />
        <div>
          <small>{entry.category || "Event"}</small>
          <strong>{entry.title}</strong>
        </div>
        <button type="button" onClick={onClose} aria-label="Close event preview" disabled={saving}><X aria-hidden="true" size={15} /></button>
      </div>
      <p className="week-native-event-preview-time">
        {displayDate(entry.start)}
        <span>{formatTime(entry.start, timeFormat)}–{formatTime(entry.end, timeFormat)}</span>
      </p>
      {entry.notes && <p className="week-native-event-preview-notes">{entry.notes}</p>}
      {!classEvent && (
        <div className="week-native-event-preview-meta">
          <span>{entry.schedulingType}</span>
          {entry.recurring && <span>Repeats weekly</span>}
        </div>
      )}

      {classEvent ? (
        <section className={styles.classTaskCapture}>
          <div className={styles.classTaskCaptureHead}>
            <div>
              <strong>Add to To Do</strong>
              <span>{classTasks.length > 0 ? `${classTasks.length} open item${classTasks.length === 1 ? "" : "s"} for this class` : "New work will stay attached to this class on Calendar."}</span>
            </div>
          </div>
          <form className={styles.classTaskComposer} onSubmit={submitClassTask}>
            <label className={styles.classTaskTitle}>
              <span>Task</span>
              <input
                ref={classTaskInput}
                name="classTaskTitle"
                autoFocus
                autoComplete="off"
                placeholder="Type an assignment, exam, or reminder…"
                disabled={saving}
              />
            </label>
            <label className={styles.classTaskDue}>
              <span>Due</span>
              <input
                type="date"
                name="classTaskDue"
                defaultValue={toDateInputValue(entry.start)}
                disabled={saving}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={!onCreateClassTask || saving}>
              <Plus aria-hidden="true" size={14} /> {saving ? "Adding…" : "Add"}
            </button>
          </form>

          {classTasks.length > 0 && (
            <div className={styles.classTaskOpenList}>
              {classTasks.slice(0, 4).map((task) => (
                <div className={styles.classTaskOpenRow} key={task.id}>
                  <button
                    type="button"
                    className={styles.classTaskChildCheck}
                    disabled={!canToggleTask || savingTaskId === task.id}
                    onClick={() => void onCompleteTask(task.id)}
                    aria-label={`Mark ${task.title} complete`}
                  >
                    {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={10} />}
                  </button>
                  <button type="button" onClick={() => onEditTask?.(task.id)}>
                    <strong>{task.title}</strong>
                    {classTaskCalendarLabel(task, now) && <span>{classTaskCalendarLabel(task, now)}</span>}
                  </button>
                </div>
              ))}
              {classTasks.length > 4 && onOpenTasks && (
                <button type="button" className={styles.classTaskOpenMore} onClick={onOpenTasks}>
                  View all {classTasks.length}
                </button>
              )}
            </div>
          )}
        </section>
      ) : (
        <>
          {!entry.recurring && canRescheduleEvent && <p className="week-native-event-preview-hint">Drag the event to move it. Drag its bottom edge to resize.</p>}
          {entry.recurring && <p className="week-native-event-preview-hint">Open Edit to change this repeating event safely.</p>}
          <button className="week-native-event-preview-edit" type="button" onClick={() => { onClose(); onEditEvent(entry.eventId); }}>
            <Pencil aria-hidden="true" size={14} /> Edit event
          </button>
        </>
      )}
    </ModalSheet>
  );
}
