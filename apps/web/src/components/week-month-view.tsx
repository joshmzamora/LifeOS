"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Plus } from "lucide-react";
import { useRef } from "react";
import { formatTime, isSameLocalDay, localDayTimestamp, toDateInputValue } from "@/lib/dates/calendar";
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
}

type MonthDayItem =
  | { kind: "entry"; entry: WeekEntry; start: Date }
  | { kind: "task"; task: LifeOSSnapshot["tasks"][number]; start: Date };

function sortMonthDayItems(entries: WeekEntry[], dueTasks: LifeOSSnapshot["tasks"]): MonthDayItem[] {
  return [
    ...entries.map((entry): MonthDayItem => ({ kind: "entry", entry, start: entry.start })),
    ...dueTasks.map((task): MonthDayItem => ({ kind: "task", task, start: new Date(task.due!) })),
  ].sort((left, right) => left.start.getTime() - right.start.getTime());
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
}: WeekMonthViewProps) {
  const selectedDayScheduleRef = useRef<HTMLElement>(null);

  function revealAllDayItems(day: Date, outsideMonth: boolean): void {
    onSelectDate(day);
    if (outsideMonth) onChangeAnchor(day);
    // Wait for the selected-day schedule to reflect the new date before focusing it.
    window.requestAnimationFrame(() => {
      const schedule = selectedDayScheduleRef.current;
      if (!schedule) return;
      schedule.focus({ preventScroll: true });
      schedule.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
    });
  }

  const inCurrentMonth = (day: Date) => day.getMonth() === monthStart.getMonth() && day.getFullYear() === monthStart.getFullYear();
  const activeDate = selectedDate && inCurrentMonth(selectedDate) ? selectedDate
    : inCurrentMonth(selectedDay) ? selectedDay : monthStart;
  const activeIndex = monthDays.findIndex((day) => isSameLocalDay(day, activeDate));
  const activeEntries = activeIndex >= 0 ? entriesByDay[activeIndex] ?? [] : [];
  const activeTasks = activeIndex >= 0 ? dueTasksByDay[activeIndex] ?? [] : [];
  const activeItems = sortMonthDayItems(activeEntries, activeTasks);
  const activeCount = activeItems.length;

  return (
    <section className={styles.monthView} aria-label={`${monthStart.toLocaleDateString("en", { month: "long", year: "numeric" })} month calendar`}>
      <div className={styles.monthWeekdays} aria-hidden="true">
        {monthDays.slice(0, 7).map((day) => <span key={day.toISOString()}>{day.toLocaleDateString("en", { weekday: "short" })}</span>)}
      </div>
      <div className={styles.monthGrid}>
        {monthDays.map((day, index) => {
          const entries = entriesByDay[index] ?? [];
          const dueTasks = dueTasksByDay[index] ?? [];
          const items = sortMonthDayItems(entries, dueTasks);
          const visibleItems = items.slice(0, 4);
          const hiddenCount = Math.max(0, items.length - visibleItems.length);
          const outsideMonth = day.getMonth() !== monthStart.getMonth();
          const selected = isSameLocalDay(day, activeDate);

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
                data-month-date={toDateInputValue(day)}
                aria-label={`Select ${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}, ${items.length} item${items.length === 1 ? "" : "s"}`}
                aria-pressed={selected}
                onClick={() => {
                  onSelectDate(day);
                  if (outsideMonth) onChangeAnchor(day);
                }}
                onKeyDown={(event) => {
                  // Focus moves around the month grid; only activation selects a day.
                  const nextIndex = event.key === "ArrowRight" ? index + 1
                    : event.key === "ArrowLeft" ? index - 1
                    : event.key === "ArrowDown" ? index + 7
                    : event.key === "ArrowUp" ? index - 7
                    : event.key === "Home" ? 0
                    : event.key === "End" ? monthDays.length - 1
                    : null;
                  if (nextIndex === null) return;
                  event.preventDefault();
                  if (nextIndex < 0 || nextIndex >= monthDays.length) return;
                  event.currentTarget.parentElement?.parentElement
                    ?.querySelectorAll<HTMLButtonElement>("button[data-month-date]")[nextIndex]?.focus();
                }}
              >
                <span>{day.getDate()}</span>
              </button>

              <div className={styles.monthItems}>
                <div className="lifeos-month-dots" aria-hidden="true">
                  {items.slice(0, 3).map((item, itemIndex) => (
                    <span key={itemIndex} data-category={item.kind === "task" ? "task" : item.entry.kind === "work" ? "work" : calendarCategory(item.entry.category)} />
                  ))}
                </div>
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
                    aria-label={`Show all ${items.length} items for ${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}
                    onClick={() => revealAllDayItems(day, outsideMonth)}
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
      <section ref={selectedDayScheduleRef} tabIndex={-1} className="lifeos-month-selected-day" aria-label={`Schedule for ${activeDate.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}>
        <header>
          <h2>{activeDate.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}</h2>
          <span>{activeCount} item{activeCount === 1 ? "" : "s"}</span>
        </header>
        {activeCount === 0 ? (
          <p>Nothing scheduled.</p>
        ) : (
          <div className="lifeos-month-selected-list">
            {activeItems.map((item) => item.kind === "entry" ? (
              <button
                key={item.entry.key}
                type="button"
                data-category={item.entry.kind === "work" ? "work" : calendarCategory(item.entry.category)}
                onClick={(event) => item.entry.kind === "event" ? onPreviewEvent(item.entry, event.currentTarget) : onEditTask?.(item.entry.taskId)}
              >
                <span>{isAllDayLike(item.entry.start, item.entry.end) ? "All day" : formatTime(item.entry.start, timeFormat)}</span>
                <strong>{item.entry.title}</strong>
              </button>
            ) : (
              <button key={`selected-task-${item.task.id}`} type="button" data-category="task" onClick={() => onEditTask?.(item.task.id)}>
                <span>Due</span>
                <strong>{item.task.title}</strong>
              </button>
            ))}
          </div>
        )}
      </section>
    </section>
  );
}
