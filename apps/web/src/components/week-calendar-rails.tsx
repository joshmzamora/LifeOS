"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Check } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { isSameLocalDay, localDayTimestamp, toDateInputValue } from "@/lib/dates/calendar";
import { isAllDayLike } from "@/lib/planning/week-calendar-layout";
import {
  calendarCategory,
  type WeekEntry,
} from "@/lib/planning/week-view-data";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

interface WeekCalendarRailsProps {
  days: Date[];
  now: Date;
  selectedDayIndex: number;
  focusedDayIndex: number | null;
  desktopCalendarLayout: boolean;
  visibleEntriesByDay: WeekEntry[][];
  visibleDueTasksByDay: LifeOSSnapshot["tasks"][];
  classTasksByEntry: Map<string, LifeOSSnapshot["tasks"]>;
  showAllDayRail: boolean;
  expandedAllDayDay: string | null;
  savingTaskId: string | null;
  canToggleTask: boolean;
  onWeekPointerDown(event: ReactPointerEvent<HTMLDivElement>): void;
  onWeekPointerUp(event: ReactPointerEvent<HTMLDivElement>): void;
  onWeekPointerCancel(): void;
  onSelectDay(index: number): void;
  onOpenEntry(entry: WeekEntry): void;
  onCompleteTask(id: string): Promise<void>;
  onEditTask?(id: string): void;
  onToggleExpandedDay(dayKey: string): void;
}

export function WeekCalendarRails({
  days,
  now,
  selectedDayIndex,
  focusedDayIndex,
  desktopCalendarLayout,
  visibleEntriesByDay,
  visibleDueTasksByDay,
  classTasksByEntry,
  showAllDayRail,
  expandedAllDayDay,
  savingTaskId,
  canToggleTask,
  onWeekPointerDown,
  onWeekPointerUp,
  onWeekPointerCancel,
  onSelectDay,
  onOpenEntry,
  onCompleteTask,
  onEditTask,
  onToggleExpandedDay,
}: WeekCalendarRailsProps) {
  return (
    <>
      <div
        className={styles.dayStrip}
        onPointerDown={onWeekPointerDown}
        onPointerUp={onWeekPointerUp}
        onPointerCancel={onWeekPointerCancel}
      >
        <div className={styles.dayStripSpacer} aria-hidden="true" />
        {days.map((day, index) => {
          const entries = visibleEntriesByDay[index] ?? [];
          const hasFixed = entries.some((entry) => entry.schedulingType === "fixed");
          const hasFlexible = entries.some((entry) => entry.schedulingType !== "fixed");
          const hasTasks = (visibleDueTasksByDay[index]?.length ?? 0) > 0
            || entries.some((entry) => entry.kind === "event" && (classTasksByEntry.get(entry.key)?.length ?? 0) > 0);

          return (
            <button
              type="button"
              className={styles.dayTab}
              data-selected={index === selectedDayIndex}
              data-calendar-date={toDateInputValue(day)}
              data-today={isSameLocalDay(day, now)}
              data-past={localDayTimestamp(day) < localDayTimestamp(now) || undefined}
              data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined}
              data-focused={focusedDayIndex === index || undefined}
              aria-pressed={index === selectedDayIndex}
              aria-label={`Select ${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}
              key={day.toISOString()}
              onClick={() => onSelectDay(index)}
              onKeyDown={(event) => {
                // Keyboard focus follows the day strip; selection changes only on activation.
                const nextIndex = event.key === "ArrowRight" ? Math.min(index + 1, days.length - 1)
                  : event.key === "ArrowLeft" ? Math.max(index - 1, 0)
                  : event.key === "Home" ? 0
                  : event.key === "End" ? days.length - 1
                  : null;
                if (nextIndex === null) return;
                event.preventDefault();
                event.currentTarget.parentElement
                  ?.querySelectorAll<HTMLButtonElement>("button[data-calendar-date]")[nextIndex]?.focus();
              }}
            >
              <span>{day.toLocaleDateString("en", { weekday: desktopCalendarLayout ? "short" : "narrow" })}</span>
              <strong>{day.getDate()}</strong>
              <i className={styles.dayDots} aria-hidden="true">
                {hasFixed && <b data-type="fixed" />}
                {hasFlexible && <b data-type="flexible" />}
                {hasTasks && <b data-type="task" />}
              </i>
            </button>
          );
        })}
      </div>

      {showAllDayRail && (
        <div className={styles.allDayRail}>
          <span className={styles.allDayLabel}>All day</span>
          <div className={styles.allDayColumns}>
            {days.map((day, index) => {
              const dayKey = day.toDateString();
              const expanded = expandedAllDayDay === dayKey;
              const allDayEntries = (visibleEntriesByDay[index] ?? []).filter((entry) => isAllDayLike(entry.start, entry.end));
              const dueTasks = visibleDueTasksByDay[index] ?? [];
              const visibleEvents = expanded ? allDayEntries : allDayEntries.slice(0, 3);
              const remainingSlots = Math.max(0, 3 - visibleEvents.length);
              const visibleTasks = expanded ? dueTasks : dueTasks.slice(0, remainingSlots);
              const hiddenCount = Math.max(0, allDayEntries.length + dueTasks.length - visibleEvents.length - visibleTasks.length);

              return (
                <div
                  className={styles.allDayColumn}
                  data-selected={index === selectedDayIndex}
                  data-past={localDayTimestamp(day) < localDayTimestamp(now) || undefined}
                  data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined}
                  data-focused={focusedDayIndex === index || undefined}
                  key={day.toISOString()}
                >
                  {visibleEvents.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      className={styles.allDayEvent}
                      data-category={entry.kind === "work" ? "work" : calendarCategory(entry.category)}
                      data-type={entry.schedulingType}
                      onClick={() => onOpenEntry(entry)}
                    >
                      {entry.title}
                    </button>
                  ))}

                  {visibleTasks.map((task) => (
                    <div className={styles.allDayTask} data-calendar-task="true" data-category="task" key={`due-${task.id}`}>
                      <button
                        type="button"
                        className={styles.taskCheck}
                        disabled={!canToggleTask || savingTaskId === task.id}
                        onClick={() => void onCompleteTask(task.id)}
                        aria-label={`Mark ${task.title} complete`}
                      >
                        {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={12} />}
                      </button>
                      <button type="button" className={styles.allDayTaskTitle} onClick={() => onEditTask?.(task.id)} title={task.title}>
                        {task.title}
                      </button>
                    </div>
                  ))}

                  {(hiddenCount > 0 || expanded) && (
                    <button type="button" className={styles.allDayMore} onClick={() => onToggleExpandedDay(dayKey)}>
                      {expanded ? "Show less" : `+${hiddenCount} more`}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
