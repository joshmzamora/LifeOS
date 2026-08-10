import type { LifeOSSnapshot } from "@lifeos/core";
import { ChevronLeft, ChevronRight, Pencil, Trash2 } from "lucide-react";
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
import styles from "./item-management.module.css";

interface WeekViewProps {
  data: LifeOSSnapshot;
  anchorDate: Date;
  onChangeAnchor(date: Date): void;
  onSelectDate(date: Date): void;
  onEditEvent(id: string): void;
  onDeleteEvent(id: string): Promise<void>;
  preferences: LifeOSPreferences;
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
  const days = getWeekDays(anchorDate, preferences.weekStartsOn);
  const weekEnd = addDays(days[6], 1);
  const occurrences = expandEvents(data.events, days[0], weekEnd);
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const sessions = data.workSessions.filter((session) =>
    session.status !== "cancelled" &&
    Date.parse(session.plannedStart) < weekEnd.getTime() &&
    Date.parse(session.plannedEnd) > days[0].getTime());
  const today = new Date();

  return (
    <div className="view week-view">
      <header className="view-header week-header">
        <div>
          <p className="eyebrow">Seven day overview</p>
          <h1>
            {days[0].toLocaleDateString("en", { month: "short", day: "numeric" })}
            <span> to </span>
            {days[6].toLocaleDateString("en", { month: "short", day: "numeric" })}
          </h1>
        </div>
        <div className="week-controls">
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

      <div className="week-legend" aria-label="Scheduling types">
        <span><i data-type="fixed" />Fixed</span>
        <span><i data-type="flexible" />Flexible</span>
        <span><i data-type="optional" />Optional</span>
      </div>

      <section className="week-board" aria-label="Week schedule">
        {days.map((day) => {
          const dayOccurrences = occurrences.filter((item) => isSameLocalDay(item.start, day));
          const daySessions = sessions.filter((session) => isSameLocalDay(new Date(session.plannedStart), day));
          const sessionMinutes = daySessions.reduce(
            (total, session) => total + Math.max(0, (Date.parse(session.plannedEnd) - Date.parse(session.plannedStart)) / 60_000),
            0,
          );
          const openHours = Math.max(0, planningDayHours(preferences) - (minutesScheduled(dayOccurrences) + sessionMinutes) / 60);
          return (
            <article className="week-day" data-today={isSameLocalDay(day, today)} key={day.toISOString()}>
              <button className="week-day-heading" type="button" onClick={() => onSelectDate(day)}>
                <span>{day.toLocaleDateString("en", { weekday: "short" })}</span>
                <strong>{day.getDate()}</strong>
                <small>{openHours.toFixed(openHours % 1 === 0 ? 0 : 1)}h open</small>
              </button>
              <div className="week-day-items">
                {dayOccurrences.length > 0 ? (
                  <>
                  {dayOccurrences.map((item) => (
                    <div className={styles.weekEventRow} key={item.occurrenceId}>
                      <button
                        className="week-event"
                        data-type={item.schedulingType}
                        type="button"
                        onClick={() => onSelectDate(day)}
                      >
                        <time>{formatTime(item.start, preferences.timeFormat)}</time>
                        <span>{item.title}</span>
                      </button>
                      <div className={`${styles.actions} ${styles.weekActions}`} aria-label={`Manage ${item.title}`}>
                        <button type="button" onClick={() => onEditEvent(item.eventId)} aria-label={`Edit ${item.title}`}>
                          <Pencil aria-hidden="true" size={12} />
                        </button>
                        <button
                          type="button"
                          className={styles.danger}
                          onClick={() => {
                            const suffix = item.recurrence ? " and all of its occurrences" : "";
                            if (window.confirm(`Delete “${item.title}”${suffix}? This cannot be undone.`)) {
                              void onDeleteEvent(item.eventId);
                            }
                          }}
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 aria-hidden="true" size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                  {daySessions.map((session) => {
                    const task = tasks.get(session.taskId);
                    return (
                      <div className={styles.weekEventRow} key={session.id}>
                        <button
                          className="week-event"
                          data-type={task?.schedulingType ?? "flexible"}
                          type="button"
                          onClick={() => onSelectDate(day)}
                        >
                          <time>{formatTime(new Date(session.plannedStart), preferences.timeFormat)}</time>
                          <span>{task?.title ?? "Untitled task"}</span>
                          <small>{session.status.replace("_", " ")}</small>
                        </button>
                      </div>
                    );
                  })}
                  </>
                ) : (
                  daySessions.length > 0 ? (
                    daySessions.map((session) => {
                      const task = tasks.get(session.taskId);
                      return (
                        <div className={styles.weekEventRow} key={session.id}>
                          <button className="week-event" data-type={task?.schedulingType ?? "flexible"} type="button" onClick={() => onSelectDate(day)}>
                            <time>{formatTime(new Date(session.plannedStart), preferences.timeFormat)}</time>
                            <span>{task?.title ?? "Untitled task"}</span>
                            <small>{session.status.replace("_", " ")}</small>
                          </button>
                        </div>
                      );
                    })
                  ) : <p className="week-empty">Open day</p>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
