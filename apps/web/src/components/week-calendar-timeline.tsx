"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { Check } from "lucide-react";
import {
  Fragment,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { formatTime, isSameLocalDay, localDayTimestamp } from "@/lib/dates/calendar";
import {
  currentTimeTop,
  todayEntryLabels,
  isAllDayLike,
  layoutOverlappingEntries,
  layoutTimedEntry,
  type WeekVisibleWindow,
} from "@/lib/planning/week-calendar-layout";
import {
  classTaskCalendarLabel,
  hourLabel,
  sessionStatusLabel,
  taskCalendarLabel,
} from "@/lib/planning/week-view-presentation";
import {
  calendarCategory,
  isClassEvent,
  type CalendarEventEntry,
  type WeekEntry,
} from "@/lib/planning/week-view-data";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

interface SlotDraft {
  dayKey: string;
  start: Date;
  end: Date;
  top: number;
  height: number;
}

interface EventDraft {
  eventId: string;
  title: string;
  start: Date;
  end: Date;
  dayIndex: number;
  left: number;
  top: number;
  width: number;
  height: number;
  mode: "move" | "resize";
}

interface WeekCalendarTimelineProps {
  timelineScrollRef: RefObject<HTMLDivElement | null>;
  timelineRootRef: RefObject<HTMLDivElement | null>;
  dayColumnsRef: RefObject<HTMLDivElement | null>;
  timelineHeight: number;
  hourHeight: number;
  visibleWindow: WeekVisibleWindow;
  days: Date[];
  now: Date;
  selectedDayIndex: number;
  focusedDayIndex: number | null;
  desktopCalendarLayout: boolean;
  visibleEntriesByDay: WeekEntry[][];
  classTasksByEntry: Map<string, LifeOSSnapshot["tasks"]>;
  slotDraft: SlotDraft | null;
  eventDraft: EventDraft | null;
  savingEventId: string | null;
  savingTaskId: string | null;
  timeFormat: LifeOSPreferences["timeFormat"];
  preferences: LifeOSPreferences;
  canToggleTask: boolean;
  canRescheduleEvent: boolean;
  onScroll(): void;
  onSlotPointerDown(event: ReactPointerEvent<HTMLDivElement>, day: Date): void;
  onSlotPointerMove(event: ReactPointerEvent<HTMLDivElement>): void;
  onSlotPointerUp(event: ReactPointerEvent<HTMLDivElement>): void;
  onSlotPointerCancel(event: ReactPointerEvent<HTMLDivElement>): void;
  onCreateAtSlot(day: Date, column: HTMLDivElement, clientY: number): void;
  onShowWholeDay(): void;
  onStartEventGesture(
    event: ReactPointerEvent<HTMLElement>,
    entry: CalendarEventEntry,
    dayIndex: number,
    mode: "move" | "resize",
  ): void;
  onMoveEventGesture(event: ReactPointerEvent<HTMLElement>): void;
  onFinishEventGesture(event: ReactPointerEvent<HTMLElement>): void;
  onCancelEventGesture(event: ReactPointerEvent<HTMLElement>): void;
  onPreviewEvent(entry: CalendarEventEntry): void;
  onEditTask?(id: string): void;
  onCompleteTask(id: string): Promise<void>;
}

export function WeekCalendarTimeline({
  timelineScrollRef,
  timelineRootRef,
  dayColumnsRef,
  timelineHeight,
  hourHeight,
  visibleWindow,
  days,
  now,
  selectedDayIndex,
  focusedDayIndex,
  desktopCalendarLayout,
  visibleEntriesByDay,
  classTasksByEntry,
  slotDraft,
  eventDraft,
  savingEventId,
  savingTaskId,
  timeFormat,
  preferences,
  canToggleTask,
  canRescheduleEvent,
  onScroll,
  onSlotPointerDown,
  onSlotPointerMove,
  onSlotPointerUp,
  onSlotPointerCancel,
  onCreateAtSlot,
  onShowWholeDay,
  onStartEventGesture,
  onMoveEventGesture,
  onFinishEventGesture,
  onCancelEventGesture,
  onPreviewEvent,
  onEditTask,
  onCompleteTask,
}: WeekCalendarTimelineProps) {
  const todayIndex = days.findIndex((day) => isSameLocalDay(day, now));
  const nowTopInRail = todayIndex >= 0 ? currentTimeTop(now, visibleWindow, hourHeight) : null;

  return (
    <div ref={timelineScrollRef} className={styles.timelineScroll} onScroll={onScroll}>
      <div ref={timelineRootRef} className={styles.timeline} style={{ height: timelineHeight, "--week-hour-height": hourHeight + "px" } as CSSProperties}>
        <div className={styles.timeRail} aria-hidden="true">
          {visibleWindow.hours.map((hour, index) => <span key={hour} style={{ top: index * hourHeight }}>{hourLabel(hour, preferences)}</span>)}
          {nowTopInRail !== null && <strong className={styles.nowTimeLabel} style={{ top: nowTopInRail }}>{formatTime(now, timeFormat)}</strong>}
        </div>

        <div ref={dayColumnsRef} className={styles.dayColumns}>
          {days.map((day, index) => {
            const timedEntries = (visibleEntriesByDay[index] ?? []).filter((entry) => !isAllDayLike(entry.start, entry.end));
            const timeLabels = index === todayIndex ? todayEntryLabels(timedEntries, now) : undefined;
            const hiddenEarlierCount = timedEntries.filter((entry) => {
              const endMinute = entry.end.toDateString() === entry.start.toDateString()
                ? entry.end.getHours() * 60 + entry.end.getMinutes()
                : 24 * 60;
              return endMinute <= visibleWindow.startMinute;
            }).length;
            const hiddenLaterCount = timedEntries.filter((entry) => (
              entry.start.getHours() * 60 + entry.start.getMinutes() >= visibleWindow.endMinute
            )).length;
            const nowTop = isSameLocalDay(day, now) ? currentTimeTop(now, visibleWindow, hourHeight) : null;

            return (
              <div
                className={styles.dayColumn}
                data-selected={index === selectedDayIndex}
                data-today={isSameLocalDay(day, now)}
                data-past={localDayTimestamp(day) < localDayTimestamp(now) || undefined}
                data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined}
                data-focused={focusedDayIndex === index || undefined}
                key={day.toISOString()}
                style={{ height: timelineHeight }}
                onPointerDown={(event) => onSlotPointerDown(event, day)}
                onPointerMove={onSlotPointerMove}
                onPointerUp={onSlotPointerUp}
                onPointerCancel={onSlotPointerCancel}
                onDoubleClick={(event) => {
                  if (event.target !== event.currentTarget) return;
                  onCreateAtSlot(day, event.currentTarget, event.clientY);
                }}
                aria-label={`${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })} timeline. Click and drag, double-click, or touch and hold empty time to add an event.`}
              >
                {hiddenEarlierCount > 0 && (
                  <button
                    type="button"
                    className="lifeos-outlook-overflow-badge"
                    data-position="earlier"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onShowWholeDay();
                    }}
                    aria-label={`Show ${hiddenEarlierCount} earlier calendar item${hiddenEarlierCount === 1 ? "" : "s"}`}
                  >
                    ↑ {hiddenEarlierCount} earlier
                  </button>
                )}

                {hiddenLaterCount > 0 && (
                  <button
                    type="button"
                    className="lifeos-outlook-overflow-badge"
                    data-position="later"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      onShowWholeDay();
                    }}
                    aria-label={`Show ${hiddenLaterCount} later calendar item${hiddenLaterCount === 1 ? "" : "s"}`}
                  >
                    {hiddenLaterCount} later ↓
                  </button>
                )}

                {nowTop !== null && <div className={styles.nowLine} style={{ top: nowTop }} aria-label={`Current time ${formatTime(now, timeFormat)}`}><span /></div>}
                {slotDraft?.dayKey === day.toDateString() && (
                  <div className={styles.slotCreateDraft} style={{ top: slotDraft.top, height: slotDraft.height }} aria-live="polite">
                    <strong>New event</strong>
                    <span>{formatTime(slotDraft.start, timeFormat)}–{formatTime(slotDraft.end, timeFormat)}</span>
                  </div>
                )}

                {layoutOverlappingEntries(timedEntries).map(({ entry, lane, laneCount }) => {
                  const layout = layoutTimedEntry(entry.start, entry.end, visibleWindow, hourHeight);
                  if (!layout) return null;
                  const laneOffset = Math.min(lane, 3) * 7;
                  const laneWidth = 100 / laneCount;
                  const desktopPosition = desktopCalendarLayout && laneCount > 1
                    ? { left: `calc(${lane * laneWidth}% + 3px)`, width: `calc(${laneWidth}% - 6px)` }
                    : { left: `${4 + laneOffset}%`, width: `${92 - laneOffset}%` };
                  const directManipulation = entry.kind === "event" && canRescheduleEvent && !entry.recurring && !isClassEvent(entry);
                  const showTime = !desktopCalendarLayout || laneCount <= 2 || layout.height >= 80;
                  const showCategory = layout.height >= 54 && (!desktopCalendarLayout || laneCount === 1);
                  const classTasks = entry.kind === "event" && isClassEvent(entry) ? classTasksByEntry.get(entry.key) ?? [] : [];
                  const visibleClassTasks = classTasks.slice(0, 3);
                  const hiddenClassTasks = Math.max(0, classTasks.length - visibleClassTasks.length);

                  return (
                    <Fragment key={entry.key}>
                      <button
                        type="button"
                        className={`${styles.timedEvent} ${entry.kind === "event" ? "week-native-event" : ""}`}
                        data-category={entry.kind === "work" ? "work" : calendarCategory(entry.category)}
                        data-time-label={timeLabels?.get(entry.key)}
                        data-calendar-task={entry.kind === "work" || undefined}
                        data-type={entry.schedulingType}
                        data-status={entry.kind === "work" ? entry.status : undefined}
                        data-direct-manipulation={directManipulation || undefined}
                        data-saving={entry.kind === "event" && savingEventId === entry.eventId || undefined}
                        data-clipped-start={layout.startsBeforeWindow}
                        data-clipped-end={layout.endsAfterWindow}
                        data-has-class-tasks={classTasks.length > 0 || undefined}
                        data-compact={layout.height < 40 || undefined}
                        style={{ top: layout.top, height: layout.height, ...desktopPosition, zIndex: 2 + lane }}
                        title={`${entry.title} · ${formatTime(entry.start, timeFormat)}–${formatTime(entry.end, timeFormat)}`}
                        data-calendar-start={entry.start.toISOString()}
                        data-calendar-end={entry.end.toISOString()}
                        data-calendar-time={`${formatTime(entry.start, timeFormat)}–${formatTime(entry.end, timeFormat)}`}
                        onPointerDown={(event) => entry.kind === "event" && onStartEventGesture(event, entry, index, "move")}
                        onPointerMove={onMoveEventGesture}
                        onPointerUp={onFinishEventGesture}
                        onPointerCancel={onCancelEventGesture}
                        onClick={() => entry.kind === "event" ? onPreviewEvent(entry) : onEditTask?.(entry.taskId)}
                      >
                        <strong>{timeLabels?.has(entry.key) && <b className="calendar-grid-time-label">{timeLabels.get(entry.key)} </b>}{entry.title}</strong>
                        {showTime && <span>{formatTime(entry.start, timeFormat)}–{formatTime(entry.end, timeFormat)}</span>}
                        {showCategory && <small>{entry.kind === "work" ? sessionStatusLabel(entry.status) : calendarCategory(entry.category)}</small>}
                        {directManipulation && (
                          <i
                            className="week-native-resize-handle"
                            aria-hidden="true"
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              onStartEventGesture(event, entry, index, "resize");
                            }}
                            onPointerMove={onMoveEventGesture}
                            onPointerUp={onFinishEventGesture}
                            onPointerCancel={onCancelEventGesture}
                          />
                        )}
                      </button>

                      {entry.kind === "event" && classTasks.length > 0 && (
                        <div
                          className={styles.classTaskStack}
                          style={{ top: layout.top + Math.max(layout.height, 26) + 2, ...desktopPosition, zIndex: 8 + lane }}
                          data-class-task-count={classTasks.length}
                          onPointerDown={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                        >
                          {visibleClassTasks.map((task) => (
                            <div className={styles.classTaskChild} key={task.id} data-overdue={taskCalendarLabel(task, now) === "Overdue" || undefined}>
                              <button
                                type="button"
                                className={styles.classTaskChildCheck}
                                disabled={!canToggleTask || savingTaskId === task.id}
                                onClick={() => void onCompleteTask(task.id)}
                                aria-label={`Mark ${task.title} complete`}
                              >
                                {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={10} />}
                              </button>
                              <button type="button" className={styles.classTaskChildBody} onClick={() => onEditTask?.(task.id)} title={task.title}>
                                <strong>{task.title}</strong>
                                {classTaskCalendarLabel(task, now) && <span>{classTaskCalendarLabel(task, now)}</span>}
                              </button>
                            </div>
                          ))}
                          {hiddenClassTasks > 0 && (
                            <button type="button" className={styles.classTaskMore} onClick={() => onPreviewEvent(entry)}>
                              +{hiddenClassTasks} more
                            </button>
                          )}
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            );
          })}
        </div>

        {eventDraft && (
          <div
            className="week-native-drag-ghost"
            data-mode={eventDraft.mode}
            style={{ left: eventDraft.left, top: eventDraft.top, width: eventDraft.width, height: eventDraft.height }}
            aria-live="polite"
          >
            <strong>{eventDraft.title}</strong>
            <span>{formatTime(eventDraft.start, timeFormat)}–{formatTime(eventDraft.end, timeFormat)}</span>
          </div>
        )}
      </div>
    </div>
  );
}
