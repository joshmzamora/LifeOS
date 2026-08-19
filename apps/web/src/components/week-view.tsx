"use client";

import type { LifeOSSnapshot, SchedulingType, WorkSessionStatus } from "@lifeos/core";
import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { addDays, expandEvents, formatTime, getWeekDays, isSameLocalDay } from "@/lib/dates/calendar";
import {
  currentTimeTop,
  isAllDayLike,
  layoutTimedEntry,
  WEEK_HOUR_HEIGHT,
  weekVisibleWindow,
} from "@/lib/planning/week-calendar-layout";
import { createWeekWorkloadSummary, type WeekMode } from "@/lib/planning/week-mode";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { planningDayHours } from "@/lib/preferences/preferences";
import weekStyles from "./week-view.module.css";
import workloadStyles from "./week-workload.module.css";

interface WeekViewProps {
  data: LifeOSSnapshot;
  anchorDate: Date;
  onChangeAnchor(date: Date): void;
  onSelectDate(date: Date): void;
  onAddOnDate?(date: Date): void;
  onEditEvent(id: string): void;
  onDeleteEvent?(id: string): Promise<void>;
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

type SwipeWeekGesture = { pointerId: number; startX: number; startY: number };
type SlotGesture = {
  pointerId: number;
  day: Date;
  column: HTMLDivElement;
  startX: number;
  startY: number;
  clientY: number;
  timer: number;
};

const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";
const WEEK_MODE_STORAGE_KEY = "lifeos.week-mode.v1";
const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const SELECTED_DATE_HAS_TIME_KEY = "lifeos.selected-date-has-time.v1";
const SLOT_LONG_PRESS_MS = 420;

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
    // Week restoration is optional.
  }
}

function initialWeekMode(): WeekMode {
  if (typeof window === "undefined") return "calendar";
  try {
    return window.localStorage.getItem(WEEK_MODE_STORAGE_KEY) === "workload" ? "workload" : "calendar";
  } catch {
    return "calendar";
  }
}

function saveWeekMode(mode: WeekMode): void {
  try {
    window.localStorage.setItem(WEEK_MODE_STORAGE_KEY, mode);
  } catch {
    // Display preference only.
  }
}

function saveAddContext(date: Date, hasTime: boolean): void {
  try {
    window.sessionStorage.setItem(SELECTED_DATE_STORAGE_KEY, date.toISOString());
    if (hasTime) window.sessionStorage.setItem(SELECTED_DATE_HAS_TIME_KEY, "true");
    else window.sessionStorage.removeItem(SELECTED_DATE_HAS_TIME_KEY);
  } catch {
    // Add still opens with normal defaults if session storage is unavailable.
  }
}

function hoursLabel(minutes: number): string {
  const hours = minutes / 60;
  return `${hours.toFixed(hours % 1 === 0 ? 0 : 1)}h`;
}

function hourLabel(hour: number, preferences: LifeOSPreferences): string {
  const date = new Date(2000, 0, 1, hour, 0);
  if (preferences.timeFormat === "24-hour") {
    return new Intl.DateTimeFormat("en", { hour: "2-digit", hourCycle: "h23" }).format(date);
  }
  return new Intl.DateTimeFormat("en", { hour: "numeric", hour12: true }).format(date).replace(" ", "");
}

function weekTitle(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  if (first.getFullYear() !== last.getFullYear()) {
    return `${first.toLocaleDateString("en", { month: "long", year: "numeric" })} – ${last.toLocaleDateString("en", { month: "long", year: "numeric" })}`;
  }
  if (first.getMonth() !== last.getMonth()) {
    return `${first.toLocaleDateString("en", { month: "long" })} – ${last.toLocaleDateString("en", { month: "long", year: "numeric" })}`;
  }
  return first.toLocaleDateString("en", { month: "long", year: "numeric" });
}

function weekRangeLabel(days: Date[]): string {
  return `${days[0].toLocaleDateString("en", { month: "short", day: "numeric" })}–${days[6].toLocaleDateString("en", { month: "short", day: "numeric" })}`;
}

function laneEntries(entries: WeekEntry[]): Array<{ entry: WeekEntry; lane: number }> {
  const laneEnds: number[] = [];
  return entries.map((entry) => {
    const start = entry.start.getTime();
    let lane = laneEnds.findIndex((end) => end <= start);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = entry.end.getTime();
    return { entry, lane };
  });
}

export function WeekView({
  data,
  anchorDate,
  onChangeAnchor,
  onSelectDate,
  onAddOnDate,
  onEditEvent,
  preferences,
}: WeekViewProps) {
  const [mode, setMode] = useState<WeekMode>(initialWeekMode);
  const [now, setNow] = useState(() => new Date());
  const days = getWeekDays(anchorDate, preferences.weekStartsOn);
  const [selectedDayIndex, setSelectedDayIndex] = useState(() => {
    const index = days.findIndex((day) => isSameLocalDay(day, new Date()));
    return index >= 0 ? index : 0;
  });
  const selectedDay = days[Math.min(selectedDayIndex, 6)] ?? days[0];
  const restoredAnchor = useRef(false);
  const timelineScroll = useRef<HTMLDivElement | null>(null);
  const autoScrolledWeek = useRef<string | null>(null);
  const swipeWeek = useRef<SwipeWeekGesture | null>(null);
  const slotGesture = useRef<SlotGesture | null>(null);
  const weekEnd = addDays(days[6], 1);
  const occurrences = expandEvents(data.events, days[0], weekEnd);
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const sessions = data.workSessions.filter((session) =>
    session.status !== "cancelled" &&
    Date.parse(session.plannedStart) < weekEnd.getTime() &&
    Date.parse(session.plannedEnd) > days[0].getTime());
  const workload = createWeekWorkloadSummary(data, anchorDate, preferences.weekStartsOn);
  const dailyCapacityMinutes = planningDayHours(preferences) * 60;
  const visibleWindow = weekVisibleWindow(preferences.planningDayStart, preferences.planningDayEnd);
  const timelineHeight = ((visibleWindow.endMinute - visibleWindow.startMinute) / 60) * WEEK_HOUR_HEIGHT;
  const entriesByDay = days.map((day) => {
    const events = occurrences.filter((item) => isSameLocalDay(item.start, day)).map((item): WeekEntry => ({
      kind: "event",
      key: item.occurrenceId,
      title: item.title,
      start: item.start,
      end: item.end,
      schedulingType: item.schedulingType,
      eventId: item.eventId,
    }));
    const work = sessions.filter((session) => isSameLocalDay(new Date(session.plannedStart), day)).map((session): WeekEntry => ({
      kind: "work",
      key: session.id,
      title: tasks.get(session.taskId)?.title ?? "Task work session",
      start: new Date(session.plannedStart),
      end: new Date(session.plannedEnd),
      schedulingType: tasks.get(session.taskId)?.schedulingType ?? "flexible",
      status: session.status,
    }));
    return [...events, ...work].sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime() || a.key.localeCompare(b.key));
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => {
    if (slotGesture.current) window.clearTimeout(slotGesture.current.timer);
  }, []);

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

  useEffect(() => {
    if (mode !== "calendar") return;
    const weekKey = days[0].toISOString();
    if (autoScrolledWeek.current === weekKey) return;
    const frame = window.requestAnimationFrame(() => {
      const element = timelineScroll.current;
      if (!element) return;
      const todayIndex = days.findIndex((day) => isSameLocalDay(day, now));
      const nowTop = todayIndex >= 0 ? currentTimeTop(now, visibleWindow) : null;
      const planningStart = Math.max(0, ((Math.max(visibleWindow.startMinute, 8 * 60) - visibleWindow.startMinute) / 60) * WEEK_HOUR_HEIGHT - 54);
      element.scrollTop = Math.max(0, (nowTop ?? planningStart) - 120);
      autoScrolledWeek.current = weekKey;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [days, mode, now, visibleWindow]);

  function changeMode(next: WeekMode) {
    setMode(next);
    saveWeekMode(next);
  }

  function moveWeek(offset: number) {
    onChangeAnchor(addDays(anchorDate, offset * 7));
    if (navigator.vibrate && standaloneApp()) navigator.vibrate(6);
  }

  function jumpToday() {
    const next = new Date();
    const nextDays = getWeekDays(next, preferences.weekStartsOn);
    const index = nextDays.findIndex((day) => isSameLocalDay(day, next));
    setSelectedDayIndex(Math.max(0, index));
    onChangeAnchor(next);
  }

  function selectDay(index: number) {
    setSelectedDayIndex(index);
    if (navigator.vibrate && standaloneApp()) navigator.vibrate(5);
  }

  function launchAdd(date: Date, hasTime = false) {
    saveAddContext(date, hasTime);
    window.requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".mobile-quick-add")?.click());
  }

  function addOnDate(day: Date) {
    if (onAddOnDate) {
      onAddOnDate(day);
      return;
    }
    launchAdd(day, false);
  }

  function dateForSlot(day: Date, column: HTMLDivElement, clientY: number): Date {
    const rect = column.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    const rawMinute = visibleWindow.startMinute + (y / WEEK_HOUR_HEIGHT) * 60;
    const snappedMinute = Math.max(0, Math.min(24 * 60 - 15, Math.round(rawMinute / 15) * 15));
    const date = new Date(day);
    date.setHours(Math.floor(snappedMinute / 60), snappedMinute % 60, 0, 0);
    return date;
  }

  function createAtSlot(day: Date, column: HTMLDivElement, clientY: number) {
    const date = dateForSlot(day, column, clientY);
    if (navigator.vibrate && standaloneApp()) navigator.vibrate([8, 20, 10]);
    launchAdd(date, true);
  }

  function startSlotPress(event: ReactPointerEvent<HTMLDivElement>, day: Date) {
    if (event.target !== event.currentTarget) return;
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    if (slotGesture.current) window.clearTimeout(slotGesture.current.timer);
    const column = event.currentTarget;
    const clientY = event.clientY;
    const gesture: SlotGesture = {
      pointerId: event.pointerId,
      day,
      column,
      startX: event.clientX,
      startY: event.clientY,
      clientY,
      timer: 0,
    };
    gesture.timer = window.setTimeout(() => {
      if (slotGesture.current !== gesture) return;
      slotGesture.current = null;
      createAtSlot(gesture.day, gesture.column, gesture.clientY);
    }, SLOT_LONG_PRESS_MS);
    slotGesture.current = gesture;
  }

  function moveSlotPress(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = slotGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) <= 11) return;
    window.clearTimeout(gesture.timer);
    slotGesture.current = null;
  }

  function finishSlotPress(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = slotGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    window.clearTimeout(gesture.timer);
    slotGesture.current = null;
  }

  function startWeekSwipe(event: ReactPointerEvent<HTMLElement>) {
    if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
    swipeWeek.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY };
  }

  function finishWeekSwipe(event: ReactPointerEvent<HTMLElement>) {
    const gesture = swipeWeek.current;
    swipeWeek.current = null;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    moveWeek(dx < 0 ? 1 : -1);
  }

  const todayIndex = days.findIndex((day) => isSameLocalDay(day, now));
  const nowTopInRail = todayIndex >= 0 ? currentTimeTop(now, visibleWindow) : null;

  return (
    <div className={`view week-view ${weekStyles.root}`} data-week-calendar="true">
      <header className={`view-header week-header ${weekStyles.header}`}>
        <div className={weekStyles.headerCopy}>
          <p className="eyebrow">Calendar</p>
          <h1>{weekTitle(days)}</h1>
          <span className={weekStyles.range}>{weekRangeLabel(days)}</span>
        </div>
        <div className={`week-controls ${weekStyles.controls}`}>
          <button type="button" onClick={() => moveWeek(-1)} aria-label="Previous week"><ChevronLeft aria-hidden="true" size={20} /></button>
          <button className={`today-jump ${weekStyles.todayJump}`} type="button" onClick={jumpToday}>Today</button>
          <button type="button" onClick={() => moveWeek(1)} aria-label="Next week"><ChevronRight aria-hidden="true" size={20} /></button>
          <button className={weekStyles.headerAdd} type="button" onClick={() => addOnDate(selectedDay)} aria-label={`Add on ${selectedDay.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}><Plus aria-hidden="true" size={18} /></button>
        </div>
      </header>

      <div className={workloadStyles.modeSwitch} role="group" aria-label="Week view mode">
        <button type="button" data-active={mode === "calendar"} onClick={() => changeMode("calendar")}><CalendarDays aria-hidden="true" size={15} /> Calendar</button>
        <button type="button" data-active={mode === "workload"} onClick={() => changeMode("workload")}><BarChart3 aria-hidden="true" size={15} /> Workload</button>
      </div>

      {mode === "calendar" ? (
        <section className={weekStyles.calendarShell} aria-label="Week calendar">
          <div className={weekStyles.dayStrip} onPointerDown={startWeekSwipe} onPointerUp={finishWeekSwipe} onPointerCancel={() => { swipeWeek.current = null; }}>
            <div className={weekStyles.dayStripSpacer} aria-hidden="true" />
            {days.map((day, index) => {
              const entries = entriesByDay[index] ?? [];
              const hasFixed = entries.some((entry) => entry.schedulingType === "fixed");
              const hasFlexible = entries.some((entry) => entry.schedulingType !== "fixed");
              return (
                <button type="button" className={weekStyles.dayTab} data-selected={index === selectedDayIndex} data-today={isSameLocalDay(day, now)} aria-pressed={index === selectedDayIndex} key={day.toISOString()} onClick={() => selectDay(index)}>
                  <span>{day.toLocaleDateString("en", { weekday: "narrow" })}</span>
                  <strong>{day.getDate()}</strong>
                  <i className={weekStyles.dayDots} aria-hidden="true">{hasFixed && <b data-type="fixed" />}{hasFlexible && <b data-type="flexible" />}</i>
                </button>
              );
            })}
          </div>

          {entriesByDay.some((entries) => entries.some((entry) => isAllDayLike(entry.start, entry.end))) && (
            <div className={weekStyles.allDayRail}>
              <span className={weekStyles.allDayLabel}>all-day</span>
              <div className={weekStyles.allDayColumns}>
                {days.map((day, index) => (
                  <div className={weekStyles.allDayColumn} data-selected={index === selectedDayIndex} key={day.toISOString()}>
                    {(entriesByDay[index] ?? []).filter((entry) => isAllDayLike(entry.start, entry.end)).map((entry) => (
                      <button key={entry.key} type="button" className={weekStyles.allDayEvent} data-type={entry.schedulingType} onClick={() => entry.kind === "event" ? onEditEvent(entry.eventId) : onSelectDate(day)}>{entry.title}</button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div ref={timelineScroll} className={weekStyles.timelineScroll}>
            <div className={weekStyles.timeline} style={{ height: timelineHeight }}>
              <div className={weekStyles.timeRail} aria-hidden="true">
                {visibleWindow.hours.map((hour, index) => <span key={hour} style={{ top: index * WEEK_HOUR_HEIGHT }}>{hourLabel(hour, preferences)}</span>)}
                {nowTopInRail !== null && <strong className={weekStyles.nowTimeLabel} style={{ top: nowTopInRail }}>{formatTime(now, preferences.timeFormat)}</strong>}
              </div>
              <div className={weekStyles.dayColumns}>
                {days.map((day, index) => {
                  const timedEntries = (entriesByDay[index] ?? []).filter((entry) => !isAllDayLike(entry.start, entry.end));
                  const nowTop = isSameLocalDay(day, now) ? currentTimeTop(now, visibleWindow) : null;
                  return (
                    <div
                      className={weekStyles.dayColumn}
                      data-selected={index === selectedDayIndex}
                      data-today={isSameLocalDay(day, now)}
                      key={day.toISOString()}
                      style={{ height: timelineHeight }}
                      onPointerDown={(event) => startSlotPress(event, day)}
                      onPointerMove={moveSlotPress}
                      onPointerUp={finishSlotPress}
                      onPointerCancel={finishSlotPress}
                      onDoubleClick={(event) => {
                        if (event.target !== event.currentTarget) return;
                        createAtSlot(day, event.currentTarget, event.clientY);
                      }}
                      aria-label={`${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })} timeline. Double-click, or touch and hold, empty time to add an event.`}
                    >
                      {nowTop !== null && <div className={weekStyles.nowLine} style={{ top: nowTop }} aria-label={`Current time ${formatTime(now, preferences.timeFormat)}`}><span /></div>}
                      {laneEntries(timedEntries).map(({ entry, lane }) => {
                        const layout = layoutTimedEntry(entry.start, entry.end, visibleWindow);
                        if (!layout) return null;
                        const laneOffset = Math.min(lane, 3) * 7;
                        return (
                          <button
                            key={entry.key}
                            type="button"
                            className={weekStyles.timedEvent}
                            data-type={entry.schedulingType}
                            data-status={entry.kind === "work" ? entry.status : undefined}
                            data-clipped-start={layout.startsBeforeWindow}
                            data-clipped-end={layout.endsAfterWindow}
                            style={{ top: layout.top, height: layout.height, left: `${4 + laneOffset}%`, width: `${92 - laneOffset}%`, zIndex: 2 + lane }}
                            onClick={() => entry.kind === "event" ? onEditEvent(entry.eventId) : onSelectDate(day)}
                          >
                            <strong>{entry.title}</strong>
                            <span>{formatTime(entry.start, preferences.timeFormat)}–{formatTime(entry.end, preferences.timeFormat)}</span>
                            {layout.height >= 54 && <small>{entry.kind === "work" ? sessionStatusLabel(entry.status) : entry.schedulingType}</small>}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className={weekStyles.mobileDayFooter}>
            <div><strong>{selectedDay.toLocaleDateString("en", { weekday: "long" })}</strong><span>{selectedDay.toLocaleDateString("en", { month: "long", day: "numeric" })}</span></div>
            <button type="button" onClick={() => addOnDate(selectedDay)}><Plus aria-hidden="true" size={16} /> Add</button>
          </div>
        </section>
      ) : (
        <section className={workloadStyles.workload} aria-label="Weekly workload">
          <div className={workloadStyles.summaryGrid}>
            <article><span>Fixed time</span><strong>{hoursLabel(workload.totalFixedMinutes)}</strong><small>classes and commitments</small></article>
            <article><span>Planned work</span><strong>{hoursLabel(workload.totalPlannedMinutes)}</strong><small>scheduled task sessions</small></article>
            <article data-alert={workload.openDeadlines > 0}><span>Deadlines</span><strong>{workload.openDeadlines}</strong><small>open this week</small></article>
            <article data-alert={workload.overloadedDays > 0}><span>Pressure</span><strong>{workload.overloadedDays > 0 ? `${workload.overloadedDays} overloaded` : workload.heavyDays > 0 ? `${workload.heavyDays} heavy` : "Balanced"}</strong><small>days needing attention</small></article>
          </div>
          <div className={workloadStyles.dayLoads}>
            {days.map((day, index) => {
              const load = workload.days[index];
              const busyMinutes = (load?.fixedMinutes ?? 0) + (load?.plannedMinutes ?? 0);
              const percent = Math.min(100, Math.round((busyMinutes / Math.max(1, dailyCapacityMinutes)) * 100));
              return (
                <button type="button" className={workloadStyles.dayLoad} data-load={load?.load ?? "light"} data-today={isSameLocalDay(day, now)} key={day.toISOString()} onClick={() => onSelectDate(day)}>
                  <div className={workloadStyles.dayTop}><div><span>{day.toLocaleDateString("en", { weekday: "short" })}</span><strong>{day.toLocaleDateString("en", { month: "short", day: "numeric" })}</strong></div><em>{load?.load ?? "light"}</em></div>
                  <div className={workloadStyles.loadBar} aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>
                  <div className={workloadStyles.metrics}>
                    <span><strong>{hoursLabel(load?.fixedMinutes ?? 0)}</strong> fixed</span>
                    <span><strong>{hoursLabel(load?.plannedMinutes ?? 0)}</strong> work</span>
                    <span><strong>{load?.dueTasks ?? 0}</strong> due</span>
                    <span><strong>{Math.max(0, Math.round((dailyCapacityMinutes - busyMinutes) / 60))}h</strong> capacity</span>
                  </div>
                </button>
              );
            })}
          </div>
          <p className={workloadStyles.note}>Workload is a planning signal, not a score. Fixed commitments, planned work, and nearby deadlines raise pressure so LifeOS can move flexible work before a day becomes unrealistic.</p>
        </section>
      )}
    </div>
  );
}
