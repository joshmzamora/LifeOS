"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Plus } from "lucide-react";
import { formatTime, isSameLocalDay, localDayTimestamp } from "@/lib/dates/calendar";
import { isAllDayLike } from "@/lib/planning/week-calendar-layout";
import { calendarCategory, type CalendarEventEntry, type WeekEntry } from "@/lib/planning/week-view-data";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

interface WeekMonthViewProps {
  monthStart: Date;
  monthDays: Date[];
  entriesByDay: WeekEntry[][];
  dueTasksByDay: LifeOSSnapshot["tasks"][number][][];
  selectedDate?: Date;
  selectedDay: Date;
  now: Date;
  timeFormat: LifeOSPreferences["timeFormat"];
  onSelectDate(date: Date): void;
  onChangeAnchor(date: Date): void;
  onAddDate(date: Date): void;
  onPreviewEvent(entry: CalendarEventEntry, element?: HTMLElement): void;
  onEditTask?(id: string): void;
  onOpenWeek(date: Date): void;
}

export function WeekMonthView({
  monthStart,
  monthDays,
  entriesByDay,
  dueTasksByDay,
  selectedDate,
  selectedDay,
  now,
  timeFormat,
  onSelectDate,
  onChangeAnchor,
  onAddDate,
  onPreviewEvent,
  onEditTask,
  onOpenWeek,
}: WeekMonthViewProps) {
  return (
    <section className={styles.monthView} aria-label={`${monthStart.toLocaleDateString("en", { month: "long", year: "numeric" })} month calendar`}>
      <div className={styles.monthWeekdays} aria-hidden="true">
        {monthDays.slice(0, 7).map((day) => <span key={day.toISOString()}>{day.toLocaleDateString("en", { weekday: "short" })}</span>)}
      </div>
      <div className={styles.monthGrid}>
        {monthDays.map((day, index) => {
          const entries = entriesByDay[index] ?? [];
          const dueTasks = dueTasksByDay[index] ?? [];
          const items = [
            ...entries.map((entry) => ({ kind: "entry" as const, entry, start: entry.start })),
            ...dueTasks.map((task) => ({ kind: "task" as const, task, start: new Date(task.due!) })),
          ].sort((left, right) => left.start.getTime() - right.start.getTime());
          const visibleItems = items.slice(0, 4);
          const hiddenCount = Math.max(0, items.length - visibleItems.length);
          const outsideMonth = day.getMonth() !== monthStart.getMonth();
          const selected = isSameLocalDay(day, selectedDate ?? selectedDay);

          return (
            <div
              className={styles.monthDay}
              data-outside-month={outsideMonth || undefined}
              data-today={isSameLocalDay(day, now) || undefined}
              data-past={localDayTimestamp(day) < localDayTimestamp(now) || undefined}
              data-selected={selected || undefined}
              key={day.toISOString()}
              onDoubleClick={(event) => {
                if (event.target !== event.currentTarget) return;
                onAddDate(day);
              }}
            >
              <button
                type="button"
                className={styles.monthDayNumber}
                aria-label={`Select ${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}
                onClick={() => {
                  onSelectDate(day);
                  if (outsideMonth) onChangeAnchor(day);
                }}
              >
                <span>{day.getDate()}</span>
              </button>

              <div className={styles.monthItems}>
                {visibleItems.map((item) => item.kind === "entry" ? (
                  <button
                    key={`month-entry-${item.entry.key}`}
                    type="button"
                    className={styles.monthItem}
                    data-category={item.entry.kind === "work" ? "work" : calendarCategory(item.entry.category)}
                    onClick={(event) => item.entry.kind === "event"
                      ? onPreviewEvent(item.entry, event.currentTarget)
                      : onEditTask?.(item.entry.taskId)}
                    title={item.entry.title}
                  >
                    <span>{isAllDayLike(item.entry.start, item.entry.end) ? "" : formatTime(item.entry.start, timeFormat)}</span>
                    <strong>{item.entry.title}</strong>
                  </button>
                ) : (
                  <button
                    key={`month-task-${item.task.id}`}
                    type="button"
                    className={styles.monthItem}
                    data-category="task"
                    onClick={() => onEditTask?.(item.task.id)}
                    title={item.task.title}
                  >
                    <span>Due</span>
                    <strong>{item.task.title}</strong>
                  </button>
                ))}
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    className={styles.monthMore}
                    onClick={() => {
                      onSelectDate(day);
                      onOpenWeek(day);
                    }}
                  >
                    +{hiddenCount} more
                  </button>
                )}
              </div>

              <button type="button" className={styles.monthAdd} onClick={() => onAddDate(day)} aria-label={`Add event on ${day.toLocaleDateString("en", { month: "long", day: "numeric" })}`}>
                <Plus aria-hidden="true" size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
