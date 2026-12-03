"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Plus } from "lucide-react";
import { displayDate } from "@/lib/dates/display-date";
import { formatTime } from "@/lib/dates/calendar";
import { isAllDayLike, todayEntryLabels } from "@/lib/planning/week-calendar-layout";
import { isClassEvent, type CalendarEventEntry, type WeekEntry } from "@/lib/planning/week-view-data";
import { sessionStatusLabel } from "@/lib/planning/week-view-presentation";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

interface WeekDayAgendaProps {
  selectedDay: Date;
  now: Date;
  entries: WeekEntry[];
  tasks: LifeOSSnapshot["tasks"];
  timeFormat: LifeOSPreferences["timeFormat"];
  onAdd(): void;
  onPreviewEvent(entry: CalendarEventEntry): void;
  onEditEvent(id: string): void;
  onEditTask?(id: string): void;
}

export function WeekDayAgenda({
  selectedDay,
  now,
  entries,
  tasks,
  timeFormat,
  onAdd,
  onPreviewEvent,
  onEditEvent,
  onEditTask,
}: WeekDayAgendaProps) {
  const labels = todayEntryLabels(entries, now);
  const relativeDate = displayDate(selectedDay, now);
  return (
    <section className={styles.dayAgenda} aria-label={`Agenda for ${selectedDay.toLocaleDateString()}`}>
      <header>
        <div className="calendar-agenda-heading">
          <h2>{selectedDay.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</h2>
          {(relativeDate === "Today" || relativeDate === "Tomorrow") && <b>{relativeDate}</b>}
        </div>
        <button type="button" onClick={onAdd}><Plus aria-hidden="true" size={15} /> Add</button>
      </header>

      {entries.length === 0 && tasks.length === 0 ? (
        <p className={styles.agendaEmpty}>Nothing scheduled.</p>
      ) : (
        <div className={styles.agendaList}>
          {entries.map((entry) => (
            <button
              type="button"
              key={entry.key}
              data-time-label={labels.get(entry.key)}
              data-category={entry.kind === "work" ? "work" : entry.category || "personal"}
              onClick={() => entry.kind === "event"
                ? (isClassEvent(entry) ? onPreviewEvent(entry) : onEditEvent(entry.eventId))
                : onEditTask?.(entry.taskId)}
            >
              <span className="calendar-agenda-clock">{isAllDayLike(entry.start, entry.end) ? "All day" : <>
                <time dateTime={entry.start.toISOString()}>{formatTime(entry.start, timeFormat)}</time>
                <time dateTime={entry.end.toISOString()} aria-label={`Ends at ${formatTime(entry.end, timeFormat)}`}>{formatTime(entry.end, timeFormat)}</time>
              </>}</span>
              <strong>{entry.title}</strong>
              <small>{labels.has(entry.key) && <b className="calendar-time-label">{labels.get(entry.key)}</b>}{entry.kind === "event" ? entry.category || "Event" : `${sessionStatusLabel(entry.status)} work`}</small>
            </button>
          ))}
          {tasks.map((task) => (
            <button type="button" key={`due-${task.id}`} data-category="task" onClick={() => onEditTask?.(task.id)}>
              <span>{task.due ? "Due" : "Task"}</span>
              <strong>{task.title}</strong>
              <small>{task.estimatedMinutes ? `${task.estimatedMinutes} min task` : "Estimate needed"}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
