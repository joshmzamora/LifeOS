"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Check, Plus, Sparkles } from "lucide-react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { isSameLocalDay, localDayTimestamp } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { isAllDayLike } from "@/lib/planning/week-calendar-layout";
import {
  calendarCategory,
  type WeekEntry,
} from "@/lib/planning/week-view-data";
import styles from "./week-view.module.css";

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
  renderUpcomingInGrid: boolean;
  showUpcoming: boolean;
  upcomingByDay: UtdEventCandidate[][];
  addingUpcomingId: string | null;
  canAddUpcoming: boolean;
  savingTaskId: string | null;
  canToggleTask: boolean;
  onWeekPointerDown(event: ReactPointerEvent<HTMLDivElement>): void;
  onWeekPointerUp(event: ReactPointerEvent<HTMLDivElement>): void;
  onWeekPointerCancel(): void;
  onSelectDay(index: number): void;
  onSelectUpcoming(event: UtdEventCandidate): void;
  onAddUpcoming(event: UtdEventCandidate): Promise<void>;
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
  renderUpcomingInGrid,
  showUpcoming,
  upcomingByDay,
  addingUpcomingId,
  canAddUpcoming,
  savingTaskId,
  canToggleTask,
  onWeekPointerDown,
  onWeekPointerUp,
  onWeekPointerCancel,
  onSelectDay,
  onSelectUpcoming,
  onAddUpcoming,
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
              data-today={isSameLocalDay(day, now)}
              data-past={localDayTimestamp(day) < localDayTimestamp(now) || undefined}
              data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined}
              data-focused={focusedDayIndex === index || undefined}
              aria-pressed={index === selectedDayIndex}
              aria-label={`Select ${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}
              key={day.toISOString()}
              onClick={() => onSelectDay(index)}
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
                  {renderUpcomingInGrid && showUpcoming && (upcomingByDay[index] ?? [])
                    .filter((event) => event.allDay)
                    .slice(0, 1)
                    .map((event) => (
                      <div key={`upcoming-all-day-${event.externalId}`} className={styles.upcomingAllDayGhost} title={event.title}>
                        <button type="button" className={styles.upcomingGhostMain} onClick={() => onSelectUpcoming(event)}>
                          <Sparkles aria-hidden="true" size={10} />
                          <strong>{event.title}</strong>
                        </button>
                        <button
                          type="button"
                          className={styles.upcomingGhostAdd}
                          aria-label={`Add ${event.title} to Calendar`}
                          disabled={!canAddUpcoming || addingUpcomingId === event.externalId}
                          onClick={() => void onAddUpcoming(event)}
                        >
                          {addingUpcomingId === event.externalId ? "…" : <Plus aria-hidden="true" size={11} />}
                        </button>
                      </div>
                    ))}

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
