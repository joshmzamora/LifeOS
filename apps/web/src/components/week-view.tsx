"use client";

import type { LifeOSSnapshot, SchedulingType, WorkSessionStatus } from "@lifeos/core";
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  addDays,
  expandEvents,
  formatTime,
  getWeekDays,
  isSameLocalDay,
  minutesScheduled,
} from "@/lib/dates/calendar";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { planningDayHours } from "@/lib/preferences/preferences";
import { ConfirmActionSheet } from "./confirm-action-sheet";
import styles from "./item-management.module.css";
import weekStyles from "./week-view.module.css";

interface WeekViewProps {
  data: LifeOSSnapshot;
  anchorDate: Date;
  onChangeAnchor(date: Date): void;
  onSelectDate(date: Date): void;
  onEditEvent(id: string): void;
  onDeleteEvent(id: string): Promise<void>;
  preferences: LifeOSPreferences;
}

type WeekEntry =
  | {
      kind: "event";
      key: string;
      title: string;
      start: Date;
      end: Date;
      schedulingType: SchedulingType;
      eventId: string;
      recurring: boolean;
    }
  | {
      kind: "work";
      key: string;
      title: string;
      start: Date;
      end: Date;
      schedulingType: SchedulingType;
      status: WorkSessionStatus;
    };

type DeleteEventCandidate = {
  eventId: string;
  title: string;
  recurring: boolean;
};

const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";

function sessionStatusLabel(status: WorkSessionStatus): string {
  if (status === "in_progress") return "In progress";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function loadStoredWeekAnchor(): Date | null {
  try {
    const stored = window.sessionStorage.getItem(WEEK_ANCHOR_STORAGE_KEY);
    if (!stored) return null;
    const date = new Date(stored);
    return Number.isFinite(date.getTime()) ? date : null;
  } catch {
    return null;
  }
}

function saveStoredWeekAnchor(date: Date): void {
  try {
    window.sessionStorage.setItem(WEEK_ANCHOR_STORAGE_KEY, date.toISOString());
  } catch {
    // Week restoration is a convenience; navigation should still work without storage.
  }
}

export function WeekView({
  data,
  anchorDate,
  onChangeAnchor,
  onSelectDate,
  onEditEvent,
  onDeleteEvent,
  preferences,
}: WeekViewProps) {
  const [deleteEvent, setDeleteEvent] = useState<DeleteEventCandidate | null>(null);
  const [deleting, setDeleting] = useState(false);
  const restoredAnchor = useRef(false);
  const days = getWeekDays(anchorDate, preferences.weekStartsOn);
  const weekEnd = addDays(days[6], 1);
  const occurrences = expandEvents(data.events, days[0], weekEnd);
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const sessions = data.workSessions.filter((session) =>
    session.status !== "cancelled" &&
    Date.parse(session.plannedStart) < weekEnd.getTime() &&
    Date.parse(session.plannedEnd) > days[0].getTime());
  const today = new Date();

  useEffect(() => {
    if (!standaloneApp()) return;
    if (!restoredAnchor.current) {
      restoredAnchor.current = true;
      const stored = loadStoredWeekAnchor();
      if (stored && !isSameLocalDay(stored, anchorDate)) {
        onChangeAnchor(stored);
        return;
      }
    }
    saveStoredWeekAnchor(anchorDate);
  }, [anchorDate, onChangeAnchor]);

  async function confirmDelete() {
    if (!deleteEvent || deleting) return;
    setDeleting(true);
    try {
      await onDeleteEvent(deleteEvent.eventId);
      setDeleteEvent(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className={`view week-view ${weekStyles.root}`}>
      <header className="view-header week-header">
        <div>
          <p className="eyebrow">Your maintained plan</p>
          <h1>
            {days[0].toLocaleDateString("en", { month: "short", day: "numeric" })}
            <span> to </span>
            {days[6].toLocaleDateString("en", { month: "short", day: "numeric" })}
          </h1>
        </div>
        <div className={`week-controls ${weekStyles.controls}`}>
          <button type="button" onClick={() => onChangeAnchor(addDays(anchorDate, -7))} aria-label="Previous week">
            <ChevronLeft aria-hidden="true" size={20} />
          </button>
          <button className="today-jump" type="button" onClick={() => onChangeAnchor(new Date())}>
            Today
          </button>
          <button type="button" onClick={() => onChangeAnchor(addDays(anchorDate, 7))} aria-label="Next week">
            <ChevronRight aria-hidden="true" size={20} />
          </button>
        </div>
      </header>

      <div className={`week-legend ${weekStyles.legend}`} aria-label="Schedule flexibility">
        <span><i data-type="fixed" />Fixed</span>
        <span><i data-type="flexible" />Flexible</span>
        <span><i data-type="optional" />Optional</span>
      </div>

      <section className={`week-board ${weekStyles.board}`} aria-label="Week schedule">
        {days.map((day) => {
          const dayOccurrences = occurrences.filter((item) => isSameLocalDay(item.start, day));
          const daySessions = sessions.filter((session) => isSameLocalDay(new Date(session.plannedStart), day));
          const occupiedSessionMinutes = daySessions
            .filter((session) => session.status !== "skipped")
            .reduce(
              (total, session) => total + Math.max(0, (Date.parse(session.plannedEnd) - Date.parse(session.plannedStart)) / 60_000),
              0,
            );
          const openHours = Math.max(0, planningDayHours(preferences) - (minutesScheduled(dayOccurrences) + occupiedSessionMinutes) / 60);
          const entries: WeekEntry[] = [
            ...dayOccurrences.map((item): WeekEntry => ({
              kind: "event",
              key: item.occurrenceId,
              title: item.title,
              start: item.start,
              end: item.end,
              schedulingType: item.schedulingType,
              eventId: item.eventId,
              recurring: Boolean(item.recurrence),
            })),
            ...daySessions.map((session): WeekEntry => ({
              kind: "work",
              key: session.id,
              title: tasks.get(session.taskId)?.title ?? "Task work session",
              start: new Date(session.plannedStart),
              end: new Date(session.plannedEnd),
              schedulingType: tasks.get(session.taskId)?.schedulingType ?? "flexible",
              status: session.status,
            })),
          ].sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime() || a.key.localeCompare(b.key));

          return (
            <article className={`week-day ${weekStyles.day}`} data-today={isSameLocalDay(day, today)} key={day.toISOString()}>
              <button className={`week-day-heading ${weekStyles.dayHeading}`} type="button" onClick={() => onSelectDate(day)}>
                <span>{day.toLocaleDateString("en", { weekday: "short" })}</span>
                <strong>{day.getDate()}</strong>
                <small>{openHours.toFixed(openHours % 1 === 0 ? 0 : 1)}h open</small>
              </button>
              <div className="week-day-items">
                {entries.length > 0 ? entries.map((entry) => (
                  <div className={styles.weekEventRow} key={entry.key}>
                    <button
                      className={`week-event ${weekStyles.event}`}
                      data-type={entry.schedulingType}
                      data-status={entry.kind === "work" ? entry.status : undefined}
                      type="button"
                      onClick={() => onSelectDate(day)}
                    >
                      <time>
                        {formatTime(entry.start, preferences.timeFormat)}–{formatTime(entry.end, preferences.timeFormat)}
                      </time>
                      <span>{entry.title}</span>
                      <small>{entry.kind === "work" ? sessionStatusLabel(entry.status) : "Event"}</small>
                    </button>
                    {entry.kind === "event" && (
                      <div className={`${styles.actions} ${styles.weekActions} ${weekStyles.entryActions}`} aria-label={`Manage ${entry.title}`}>
                        <button type="button" onClick={() => onEditEvent(entry.eventId)} aria-label={`Edit ${entry.title}`}>
                          <Pencil aria-hidden="true" size={12} />
                        </button>
                        <button
                          type="button"
                          className={styles.danger}
                          onClick={() => setDeleteEvent({ eventId: entry.eventId, title: entry.title, recurring: entry.recurring })}
                          aria-label={`Delete ${entry.title}`}
                        >
                          <Trash2 aria-hidden="true" size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                )) : <p className="week-empty">Open day</p>}
              </div>
            </article>
          );
        })}
      </section>

      <ConfirmActionSheet
        open={deleteEvent !== null}
        title={deleteEvent?.recurring ? "Delete recurring event?" : "Delete event?"}
        message={deleteEvent
          ? `“${deleteEvent.title}”${deleteEvent.recurring ? " and all of its occurrences" : ""} will be removed. This cannot be undone.`
          : ""}
        confirmLabel="Delete Event"
        destructive
        pending={deleting}
        onCancel={() => setDeleteEvent(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
