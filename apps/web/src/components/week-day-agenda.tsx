"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Plus } from "lucide-react";
import { displayDate } from "@/lib/dates/display-date";
import { formatTime } from "@/lib/dates/calendar";
import { isAllDayLike } from "@/lib/planning/week-calendar-layout";
import { isClassEvent, type CalendarEventEntry, type WeekEntry } from "@/lib/planning/week-view-data";
import { sessionStatusLabel } from "@/lib/planning/week-view-presentation";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

interface WeekDayAgendaProps {
  selectedDay: Date;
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
  entries,
  tasks,
  timeFormat,
  onAdd,
  onPreviewEvent,
  onEditEvent,
  onEditTask,
}: WeekDayAgendaProps) {
  return (
    <section className={styles.dayAgenda} aria-label={`Agenda for ${selectedDay.toLocaleDateString()}`}>
      <header>
        <div><h2>{displayDate(selectedDay)}</h2></div>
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
              data-category={entry.kind === "work" ? "work" : entry.category || "personal"}
              onClick={() => entry.kind === "event"
                ? (isClassEvent(entry) ? onPreviewEvent(entry) : onEditEvent(entry.eventId))
                : onEditTask?.(entry.taskId)}
            >
              <span>{isAllDayLike(entry.start, entry.end) ? "All day" : `${formatTime(entry.start, timeFormat)}–${formatTime(entry.end, timeFormat)}`}</span>
              <strong>{entry.title}</strong>
              <small>{entry.kind === "event" ? entry.category || "Event" : `${sessionStatusLabel(entry.status)} work`}</small>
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
