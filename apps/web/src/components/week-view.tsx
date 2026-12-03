"use client";
import type { LifeOSSnapshot } from "@lifeos/core";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { addDays, getWeekDays, isSameLocalDay } from "@/lib/dates/calendar";
import {
  currentTimeTop,
  isAllDayLike,
  layoutTimedEntry,
  moveCalendarRange,
  resizeCalendarRange,
} from "@/lib/planning/week-calendar-layout";
import type { WeekMode } from "@/lib/planning/week-mode";
import {
  initialWeekMode,
  initialWholeDay,
  saveAddContext,
  saveWeekMode,
  saveWholeDay,
} from "@/lib/planning/week-view-preferences";
import {
  isClassEvent,
  type CalendarEventEntry,
  type WeekEntry,
} from "@/lib/planning/week-view-data";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { deriveWeekMonthData, deriveWeekViewData } from "@/lib/planning/week-view-derived-data";
import { useWeekUpcomingOverlay } from "@/lib/planning/use-week-upcoming-overlay";
import { useWeekViewEnvironment } from "@/lib/planning/use-week-view-environment";
import { WeekCalendarRails } from "./week-calendar-rails";
import { WeekCalendarTimeline } from "./week-calendar-timeline";
import { WeekDayAgenda } from "./week-day-agenda";
import { WeekDiscoveryPanel } from "./week-discovery-panel";
import { WeekMonthView } from "./week-month-view";
import { WeekEventPreviewSheet, WeekUpcomingPreviewSheet } from "./week-preview-sheets";
import { WeekTaskPanel, type WeekTaskPanelFilter } from "./week-task-panel";
import { WeekViewToolbar } from "./week-view-toolbar";
import { WeekWorkloadView } from "./week-workload-view";
import { weekViewStyles as weekStyles } from "@/components/lifeos-style-classes";

interface WeekViewProps {
  data: LifeOSSnapshot;
  anchorDate: Date;
  selectedDate?: Date;
  onChangeAnchor(date: Date): void;
  onSelectDate(date: Date): void;
  onAddOnDate?(date: Date, durationMinutes?: number): void;
  onAddTask?(): void;
  onCreateClassTask?(classTitle: string, taskTitle: string, dueDate?: string): Promise<void>;
  onAddUpcomingEvent?(event: UtdEventCandidate): Promise<void>;
  onOpenTasks?(): void;
  onEditEvent(id: string): void;
  onEditTask?(id: string): void;
  onToggleTask?(id: string): Promise<void>;
  onDeleteEvent?(id: string): Promise<void>;
  onRescheduleEvent?(id: string, start: Date, end: Date): Promise<void>;
  preferences: LifeOSPreferences;
}

type CalendarScale = "week" | "month";

type SwipeWeekGesture = { pointerId: number; startX: number; startY: number };
type SlotGesture = {
  pointerId: number;
  pointerType: string;
  day: Date;
  column: HTMLDivElement;
  startX: number;
  startY: number;
  clientY: number;
  active: boolean;
  timer: number;
};
type SlotDraft = {
  dayKey: string;
  start: Date;
  end: Date;
  top: number;
  height: number;
};
type EventGesture = {
  pointerId: number;
  pointerType: string;
  mode: "move" | "resize";
  entry: CalendarEventEntry;
  originalDayIndex: number;
  startX: number;
  startY: number;
  grabOffsetMinutes: number;
  active: boolean;
  timer: number;
};
type EventDraft = {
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
};
type EventPreview = {
  entry: CalendarEventEntry;
};
const SLOT_LONG_PRESS_MS = 420;
const EVENT_DRAG_LONG_PRESS_MS = 280;


function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function WeekView({
  data,
  anchorDate,
  selectedDate,
  onChangeAnchor,
  onSelectDate,
  onAddOnDate,
  onAddTask,
  onCreateClassTask,
  onAddUpcomingEvent,
  onOpenTasks,
  onEditEvent,
  onEditTask,
  onToggleTask,
  onRescheduleEvent,
  preferences,
}: WeekViewProps) {
  const [mode, setMode] = useState<WeekMode>(initialWeekMode);
  const [calendarScale, setCalendarScale] = useState<CalendarScale>("week");
  const [wholeDay, setWholeDay] = useState(initialWholeDay);
  const [eventPreview, setEventPreview] = useState<EventPreview | null>(null);
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null);
  const [slotDraft, setSlotDraft] = useState<SlotDraft | null>(null);
  const [savingEventId, setSavingEventId] = useState<string | null>(null);
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [calendarSearch, setCalendarSearch] = useState("");
  const upcoming = useWeekUpcomingOverlay(onAddUpcomingEvent);
  const {
    showUpcoming,
    setShowUpcoming,
    upcomingFilter,
    setUpcomingFilter,
    upcomingFreeOnly,
    setUpcomingFreeOnly,
    upcomingEvents,
    upcomingLoading,
    selectedUpcoming,
    setSelectedUpcoming,
    addingUpcomingId,
    upcomingError,
    addUpcomingCandidate,
  } = upcoming;
  const [taskPanelOpen, setTaskPanelOpen] = useState(false);
  const [phoneCalendarView, setPhoneCalendarView] = useState<"agenda" | "timeline">("agenda");
  const [focusedDayIndex, setFocusedDayIndex] = useState<number | null>(null);
  const [taskPanelFilter, setTaskPanelFilter] = useState<WeekTaskPanelFilter>("selected");
  const [expandedAllDayDay, setExpandedAllDayDay] = useState<string | null>(null);
  const [weekDirection, setWeekDirection] = useState<"forward" | "backward" | null>(null);
  const days = useMemo(() => getWeekDays(anchorDate, preferences.weekStartsOn), [anchorDate, preferences.weekStartsOn]);
  const monthYear = anchorDate.getFullYear();
  const monthIndex = anchorDate.getMonth();
  const monthStart = useMemo(() => new Date(monthYear, monthIndex, 1), [monthYear, monthIndex]);
  const monthData = useMemo(() => calendarScale === "month"
    ? deriveWeekMonthData(data, monthStart, preferences.weekStartsOn, calendarSearch)
    : null, [calendarScale, data, monthStart, preferences.weekStartsOn, calendarSearch]);
  const monthDays = monthData?.monthDays ?? [];
  const visibleMonthEntriesByDay = monthData?.visibleMonthEntriesByDay ?? [];
  const visibleMonthDueTasksByDay = monthData?.visibleMonthDueTasksByDay ?? [];
  const [uncontrolledDayIndex, setSelectedDayIndex] = useState(() => {
    const index = days.findIndex((day) => isSameLocalDay(day, selectedDate ?? new Date()));
    return index >= 0 ? index : 0;
  });
  // Keep the selected weekday stable when synced preferences reorder the week.
  const selectedDayIndex = selectedDate
    ? (selectedDate.getDay() - preferences.weekStartsOn + 7) % 7
    : uncontrolledDayIndex;
  const selectedDay = days[Math.min(selectedDayIndex, 6)] ?? days[0];
  const desktopInitialFocusApplied = useRef(false);
  const timelineScroll = useRef<HTMLDivElement | null>(null);
  const timelineRoot = useRef<HTMLDivElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const dayColumns = useRef<HTMLDivElement | null>(null);
  const autoScrolledWeek = useRef<string | null>(null);
  const swipeWeek = useRef<SwipeWeekGesture | null>(null);
  const slotGesture = useRef<SlotGesture | null>(null);
  const eventGesture = useRef<EventGesture | null>(null);
  const eventDraftRef = useRef<EventDraft | null>(null);
  const suppressEventClick = useRef<string | null>(null);
  const weekDirectionTimer = useRef<number | undefined>(undefined);
  const { now, desktopCalendarLayout, timelineViewportHeight } = useWeekViewEnvironment({
    anchorDate,
    onChangeAnchor,
    focusedDayIndex,
    showUpcoming,
    wholeDay,
    timelineScroll,
    searchInput,
  });
  const {
    entriesByDay,
    dueTasksByDay,
    workload,
    dailyCapacityMinutes,
    selectedEntries,
    classTasksByEntry,
    selectedAgendaTasks,
    plannedTaskIds,
    openCalendarTasks,
    visibleEntriesByDay,
    visibleDueTasksByDay,
    upcomingVisibleCount,
    discoveryEvents,
    visibleWindow,
    hourHeight,
    timelineHeight,
    taskPanelTasks,
  } = useMemo(() => deriveWeekViewData({
    data,
    anchorDate,
    days,
    selectedDayIndex,
    selectedDay,
    now,
    preferences,
    wholeDay,
    desktopCalendarLayout,
    timelineViewportHeight,
    calendarSearch,
    showUpcoming,
    upcomingEvents,
    upcomingFilter,
    upcomingFreeOnly,
    focusedDayIndex,
    taskPanelFilter,
  }), [
    data, anchorDate, days, selectedDayIndex, selectedDay, now, preferences,
    wholeDay, desktopCalendarLayout, timelineViewportHeight, calendarSearch,
    showUpcoming, upcomingEvents, upcomingFilter, upcomingFreeOnly,
    focusedDayIndex, taskPanelFilter,
  ]);

  useEffect(() => {
    if (!desktopCalendarLayout || desktopInitialFocusApplied.current) return;
    desktopInitialFocusApplied.current = true;
    setMode("calendar");
    setFocusedDayIndex(null);
    setShowUpcoming(false);
    setTaskPanelOpen(false);
    setWholeDay(false);
    saveWeekMode("calendar");
    autoScrolledWeek.current = null;
  }, [desktopCalendarLayout, selectedDayIndex, setShowUpcoming]);

  useEffect(() => () => {
    if (slotGesture.current) window.clearTimeout(slotGesture.current.timer);
    if (eventGesture.current?.timer) window.clearTimeout(eventGesture.current.timer);
    if (weekDirectionTimer.current !== undefined) window.clearTimeout(weekDirectionTimer.current);
  }, []);

  useEffect(() => {
    if (mode !== "calendar") return;
    const weekKey = `${days[0].toISOString()}:${wholeDay ? "whole" : "planning"}`;
    if (autoScrolledWeek.current === weekKey) return;
    const frame = window.requestAnimationFrame(() => {
      const element = timelineScroll.current;
      if (!element) return;
      const todayIndex = days.findIndex((day) => isSameLocalDay(day, now));
      const nowTop = todayIndex >= 0 ? currentTimeTop(now, visibleWindow, hourHeight) : null;
      const planningStart = Math.max(0, ((Math.max(visibleWindow.startMinute, 8 * 60) - visibleWindow.startMinute) / 60) * hourHeight - 54);
      element.scrollTop = Math.max(0, (nowTop ?? planningStart) - 120);
      autoScrolledWeek.current = weekKey;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [days, hourHeight, mode, now, visibleWindow, wholeDay]);

  function changeMode(next: WeekMode) {
    setMode(next);
    setEventPreview(null);
    saveWeekMode(next);
  }

  function changeCalendarRange(nextWholeDay: boolean) {
    setMode("calendar");
    setCalendarScale("week");
    setWholeDay(nextWholeDay);
    if (!nextWholeDay) setFocusedDayIndex(null);
    setEventPreview(null);
    autoScrolledWeek.current = null;
    saveWeekMode("calendar");
    saveWholeDay(nextWholeDay);
  }

  function changeCalendarScale(nextScale: CalendarScale, targetDate?: Date) {
    setMode("calendar");
    setCalendarScale(nextScale);
    setEventPreview(null);
    setSlotDraft(null);
    autoScrolledWeek.current = null;

    // Keep the selected day in the visible period so creation always starts there.
    const target = targetDate ?? anchorDate;
    onSelectDate(target);

    if (nextScale === "month") {
      setFocusedDayIndex(null);
      setTaskPanelOpen(false);
      setShowUpcoming(false);
      return;
    }

    const nextDays = getWeekDays(target, preferences.weekStartsOn);
    const nextIndex = Math.max(0, nextDays.findIndex((day) => isSameLocalDay(day, target)));
    setSelectedDayIndex(nextIndex);
    setFocusedDayIndex(null);
    setShowUpcoming(false);
    setTaskPanelOpen(false);
    setWholeDay(false);
    saveWeekMode("calendar");
    saveWholeDay(false);
  }

  function toggleUpcomingOverlay() {
    if (mode !== "calendar") changeCalendarRange(false);
    setShowUpcoming((visible) => {
      const next = !visible;
      if (next) setTaskPanelOpen(false);
      return next;
    });
  }

  function moveWeek(offset: number) {
    setEventPreview(null);
    setSlotDraft(null);
    setWeekDirection(offset > 0 ? "forward" : "backward");
    // Preserve the weekday the user was viewing, including the mobile + date.
    onSelectDate(addDays(selectedDay, offset * 7));
    if (weekDirectionTimer.current !== undefined) window.clearTimeout(weekDirectionTimer.current);
    weekDirectionTimer.current = window.setTimeout(() => setWeekDirection(null), 260);
    if (navigator.vibrate && standaloneApp()) navigator.vibrate(6);
  }

  function moveCalendarPeriod(offset: number) {
    if (calendarScale === "month") {
      const target = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + offset, 1);
      onChangeAnchor(target);
      onSelectDate(target);
      setEventPreview(null);
      setSlotDraft(null);
      return;
    }

    if (focusedDayIndex === null || !desktopCalendarLayout) {
      moveWeek(offset);
      return;
    }

    const nextIndex = focusedDayIndex + offset;
    if (nextIndex >= 0 && nextIndex < 7) {
      setFocusedDayIndex(nextIndex);
      setSelectedDayIndex(nextIndex);
      onSelectDate(days[nextIndex]);
      setEventPreview(null);
      setSlotDraft(null);
      return;
    }

    const nextAnchor = addDays(anchorDate, offset > 0 ? 7 : -7);
    const nextDays = getWeekDays(nextAnchor, preferences.weekStartsOn);
    const wrappedIndex = offset > 0 ? 0 : 6;
    setFocusedDayIndex(wrappedIndex);
    setSelectedDayIndex(wrappedIndex);
    onChangeAnchor(nextAnchor);
    onSelectDate(nextDays[wrappedIndex]);
    setEventPreview(null);
    setSlotDraft(null);
  }

  function jumpToday() {
    const next = new Date();
    const nextDays = getWeekDays(next, preferences.weekStartsOn);
    const index = nextDays.findIndex((day) => isSameLocalDay(day, next));
    const nextIndex = Math.max(0, index);

    setMode("calendar");
    setCalendarScale("week");
    setSelectedDayIndex(nextIndex);
    setFocusedDayIndex(null);
    setShowUpcoming(false);
    setTaskPanelOpen(false);
    setWholeDay(false);
    saveWeekMode("calendar");
    saveWholeDay(false);
    autoScrolledWeek.current = null;
    setEventPreview(null);
    setSlotDraft(null);
    setWeekDirection(null);
    onChangeAnchor(next);
    onSelectDate(next);
  }

  function selectDay(index: number) {
    setSelectedDayIndex(index);
    onSelectDate(days[index]);
    setEventPreview(null);
    setSlotDraft(null);
    if (desktopCalendarLayout) {
      setFocusedDayIndex(null);
      autoScrolledWeek.current = null;
    }
    if (navigator.vibrate && standaloneApp()) navigator.vibrate(5);
  }

  function launchAdd(date: Date, hasTime = false, durationMinutes = 60) {
    setEventPreview(null);
    saveAddContext(date, hasTime, durationMinutes);
    window.requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(".mobile-quick-add")?.click());
  }

  function addOnDate(day: Date, durationMinutes?: number) {
    setEventPreview(null);
    if (onAddOnDate) {
      onAddOnDate(day, durationMinutes);
      return;
    }
    launchAdd(day, durationMinutes !== undefined, durationMinutes);
  }

  function dateForSlot(day: Date, column: HTMLDivElement, clientY: number): Date {
    const rect = column.getBoundingClientRect();
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    const rawMinute = visibleWindow.startMinute + (y / hourHeight) * 60;
    const snappedMinute = Math.max(0, Math.min(24 * 60 - 15, Math.round(rawMinute / 15) * 15));
    const date = new Date(day);
    date.setHours(Math.floor(snappedMinute / 60), snappedMinute % 60, 0, 0);
    return date;
  }

  function createAtSlot(day: Date, column: HTMLDivElement, clientY: number) {
    const date = dateForSlot(day, column, clientY);
    if (navigator.vibrate && standaloneApp()) navigator.vibrate([8, 20, 10]);
    addOnDate(date, 60);
  }

  function slotRange(gesture: SlotGesture, clientY: number, defaultDuration = false): SlotDraft {
    const anchor = dateForSlot(gesture.day, gesture.column, gesture.startY);
    const pointer = dateForSlot(gesture.day, gesture.column, clientY);
    const start = pointer < anchor ? pointer : anchor;
    let end = pointer < anchor ? anchor : pointer;
    if (defaultDuration || end.getTime() === start.getTime()) end = new Date(start.getTime() + 60 * 60_000);
    if (end.getTime() - start.getTime() < 15 * 60_000) end = new Date(start.getTime() + 15 * 60_000);
    const startMinute = start.getHours() * 60 + start.getMinutes();
    const durationMinutes = Math.round((end.getTime() - start.getTime()) / 60_000);
    return {
      dayKey: gesture.day.toDateString(),
      start,
      end,
      top: ((startMinute - visibleWindow.startMinute) / 60) * hourHeight,
      height: Math.max(18, (durationMinutes / 60) * hourHeight),
    };
  }

  function activateSlotGesture(gesture: SlotGesture, clientY: number, defaultDuration = false) {
    gesture.active = true;
    gesture.clientY = clientY;
    try {
      gesture.column.setPointerCapture?.(gesture.pointerId);
    } catch {
      // Pointer capture can be unavailable for synthetic input and older embedded browsers.
    }
    setSlotDraft(slotRange(gesture, clientY, defaultDuration));
  }

  function startSlotPress(event: ReactPointerEvent<HTMLDivElement>, day: Date) {
    if (event.target !== event.currentTarget) return;
    if (!event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (slotGesture.current) window.clearTimeout(slotGesture.current.timer);
    const column = event.currentTarget;
    const clientY = event.clientY;
    const gesture: SlotGesture = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      day,
      column,
      startX: event.clientX,
      startY: event.clientY,
      clientY,
      active: false,
      timer: 0,
    };
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      gesture.timer = window.setTimeout(() => {
        if (slotGesture.current !== gesture) return;
        activateSlotGesture(gesture, gesture.clientY, true);
        if (navigator.vibrate && standaloneApp()) navigator.vibrate(8);
      }, SLOT_LONG_PRESS_MS);
    }
    slotGesture.current = gesture;
  }

  function moveSlotPress(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = slotGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
    if (!gesture.active) {
      if (gesture.pointerType === "mouse" && distance > 4) {
        activateSlotGesture(gesture, event.clientY);
      } else if (gesture.pointerType !== "mouse" && distance > 11) {
        window.clearTimeout(gesture.timer);
        slotGesture.current = null;
      }
      return;
    }
    event.preventDefault();
    gesture.clientY = event.clientY;
    setSlotDraft(slotRange(gesture, event.clientY));
  }

  function finishSlotPress(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = slotGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    window.clearTimeout(gesture.timer);
    slotGesture.current = null;
    if (!gesture.active) return;
    event.preventDefault();
    const range = slotRange(gesture, event.clientY);
    setSlotDraft(null);
    const durationMinutes = Math.round((range.end.getTime() - range.start.getTime()) / 60_000);
    if (navigator.vibrate && standaloneApp()) navigator.vibrate([8, 20, 10]);
    addOnDate(range.start, durationMinutes);
  }

  function cancelSlotPress(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = slotGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    window.clearTimeout(gesture.timer);
    slotGesture.current = null;
    setSlotDraft(null);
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

  function previewEvent(entry: CalendarEventEntry) {
    if (suppressEventClick.current === entry.eventId) {
      suppressEventClick.current = null;
      return;
    }
    const classEvent = isClassEvent(entry);
    if (window.matchMedia("(max-width: 720px)").matches && !classEvent) {
      onEditEvent(entry.eventId);
      return;
    }
    setEventPreview({ entry });
  }

  function setDraft(next: EventDraft | null) {
    eventDraftRef.current = next;
    setEventDraft(next);
  }

  function activateEventGesture(gesture: EventGesture) {
    if (eventGesture.current !== gesture || gesture.active) return;
    gesture.active = true;
    setEventPreview(null);
    if (navigator.vibrate && standaloneApp()) navigator.vibrate(8);
    updateEventGesture(gesture, gesture.startX, gesture.startY);
  }

  function renderedDayColumns(): Array<{ index: number; rect: DOMRect }> {
    const container = dayColumns.current;
    if (!container) return [];
    return Array.from(container.children).flatMap((element, index) => {
      if (!(element instanceof HTMLElement)) return [];
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? [{ index, rect }] : [];
    });
  }

  function targetDayIndex(clientX: number, originalDayIndex: number): number {
    if (window.matchMedia("(max-width: 720px)").matches) return selectedDayIndex;
    const columns = renderedDayColumns();
    if (columns.length === 0) return originalDayIndex;
    const direct = columns.find(({ rect }) => clientX >= rect.left && clientX <= rect.right);
    if (direct) return direct.index;
    return columns.reduce((nearest, candidate) => {
      const nearestCenter = nearest.rect.left + nearest.rect.width / 2;
      const candidateCenter = candidate.rect.left + candidate.rect.width / 2;
      return Math.abs(clientX - candidateCenter) < Math.abs(clientX - nearestCenter) ? candidate : nearest;
    }).index;
  }

  function updateEventGesture(gesture: EventGesture, clientX: number, clientY: number) {
    const columnsRect = dayColumns.current?.getBoundingClientRect();
    const rootRect = timelineRoot.current?.getBoundingClientRect();
    if (!columnsRect || !rootRect || columnsRect.width <= 0) return;
    const phone = window.matchMedia("(max-width: 720px)").matches;
    const dayIndex = gesture.mode === "resize"
      ? gesture.originalDayIndex
      : targetDayIndex(clientX, gesture.originalDayIndex);
    const minuteAtPointer = visibleWindow.startMinute + ((clientY - columnsRect.top) / hourHeight) * 60;
    const range = gesture.mode === "resize"
      ? resizeCalendarRange(gesture.entry.start, minuteAtPointer, visibleWindow)
      : moveCalendarRange(
          gesture.entry.start,
          gesture.entry.end,
          days[dayIndex] ?? days[gesture.originalDayIndex],
          minuteAtPointer - gesture.grabOffsetMinutes,
          visibleWindow,
        );
    const layout = layoutTimedEntry(range.start, range.end, visibleWindow, hourHeight);
    if (!layout) return;
    const targetColumn = dayColumns.current?.children.item(dayIndex);
    const targetRect = targetColumn instanceof HTMLElement ? targetColumn.getBoundingClientRect() : null;
    const fallbackWidth = phone ? columnsRect.width : columnsRect.width / 7;
    const columnWidth = targetRect && targetRect.width > 0 ? targetRect.width : fallbackWidth;
    const columnLeft = targetRect && targetRect.width > 0
      ? targetRect.left
      : columnsRect.left + (phone ? 0 : dayIndex * fallbackWidth);
    const left = columnLeft - rootRect.left + 4;
    setDraft({
      eventId: gesture.entry.eventId,
      title: gesture.entry.title,
      start: range.start,
      end: range.end,
      dayIndex,
      left,
      top: layout.top,
      width: Math.max(28, columnWidth - 8),
      height: layout.height,
      mode: gesture.mode,
    });
  }

  function beginEventGesture(
    event: ReactPointerEvent<HTMLElement>,
    entry: CalendarEventEntry,
    dayIndex: number,
    mode: "move" | "resize",
  ) {
    if (!onRescheduleEvent || entry.recurring || isClassEvent(entry) || savingEventId === entry.eventId) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (eventGesture.current?.timer) window.clearTimeout(eventGesture.current.timer);
    const durationMinutes = Math.max(15, (entry.end.getTime() - entry.start.getTime()) / 60_000);
    const rect = event.currentTarget.getBoundingClientRect();
    const grabOffsetMinutes = mode === "resize"
      ? durationMinutes
      : clamp(((event.clientY - rect.top) / Math.max(1, rect.height)) * durationMinutes, 0, Math.max(0, durationMinutes - 1));
    const gesture: EventGesture = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      mode,
      entry,
      originalDayIndex: dayIndex,
      startX: event.clientX,
      startY: event.clientY,
      grabOffsetMinutes,
      active: false,
      timer: 0,
    };
    if (event.pointerType === "touch" || event.pointerType === "pen") {
      gesture.timer = window.setTimeout(() => activateEventGesture(gesture), EVENT_DRAG_LONG_PRESS_MS);
    }
    eventGesture.current = gesture;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveEventGesture(event: ReactPointerEvent<HTMLElement>) {
    const gesture = eventGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
    if (!gesture.active) {
      if (gesture.pointerType === "mouse" && distance > 4) {
        activateEventGesture(gesture);
      } else if (gesture.pointerType !== "mouse" && distance > 12) {
        if (gesture.timer) window.clearTimeout(gesture.timer);
        eventGesture.current = null;
      }
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    updateEventGesture(gesture, event.clientX, event.clientY);
  }

  function finishEventGesture(event: ReactPointerEvent<HTMLElement>) {
    const gesture = eventGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.timer) window.clearTimeout(gesture.timer);
    eventGesture.current = null;
    if (!gesture.active) return;
    event.preventDefault();
    event.stopPropagation();
    const draft = eventDraftRef.current;
    setDraft(null);
    suppressEventClick.current = gesture.entry.eventId;
    window.setTimeout(() => {
      if (suppressEventClick.current === gesture.entry.eventId) suppressEventClick.current = null;
    }, 360);
    if (!draft || draft.eventId !== gesture.entry.eventId || !onRescheduleEvent) return;
    if (draft.start.getTime() === gesture.entry.start.getTime() && draft.end.getTime() === gesture.entry.end.getTime()) return;
    setSavingEventId(gesture.entry.eventId);
    void onRescheduleEvent(gesture.entry.eventId, draft.start, draft.end)
      .catch(() => undefined)
      .finally(() => setSavingEventId((current) => current === gesture.entry.eventId ? null : current));
  }

  function cancelEventGesture(event: ReactPointerEvent<HTMLElement>) {
    const gesture = eventGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.timer) window.clearTimeout(gesture.timer);
    eventGesture.current = null;
    setDraft(null);
  }

  async function completeCalendarTask(id: string) {
    if (!onToggleTask || savingTaskId) return;
    setSavingTaskId(id);
    try {
      await onToggleTask(id);
    } finally {
      setSavingTaskId((current) => current === id ? null : current);
    }
  }

  return (
    <div className={`view week-view ${weekStyles.root}`} data-week-calendar="true" data-phone-calendar-view={phoneCalendarView} data-outlook-calendar="true" data-calendar-scale={calendarScale} data-week-direction={weekDirection ?? undefined}>
      <WeekViewToolbar
        calendarScale={calendarScale}
        calendarSearch={calendarSearch}
        searchInputRef={searchInput}
        showUpcoming={showUpcoming}
        upcomingVisibleCount={upcomingVisibleCount}
        taskPanelOpen={taskPanelOpen}
        days={days}
        selectedDay={selectedDay}
        selectedDate={selectedDate}
        monthStart={monthStart}
        phoneCalendarView={phoneCalendarView}
        mode={mode}
        wholeDay={wholeDay}
        onCalendarSearch={setCalendarSearch}
        onToggleUpcoming={toggleUpcomingOverlay}
        onToggleTasks={() => setTaskPanelOpen((open) => {
          const next = !open;
          if (next) setShowUpcoming(false);
          return next;
        })}
        onJumpToday={jumpToday}
        onMovePeriod={moveCalendarPeriod}
        onMoveWeek={moveWeek}
        onChangeScale={(scale) => changeCalendarScale(scale)}
        onAddDate={addOnDate}
        onPhoneCalendarView={setPhoneCalendarView}
        onFullDay={() => changeCalendarRange(true)}
        onModeChange={changeMode}
      />
      {mode === "calendar" ? (
        calendarScale === "month" ? (
          <WeekMonthView
            monthStart={monthStart}
            monthDays={monthDays}
            entriesByDay={visibleMonthEntriesByDay}
            dueTasksByDay={visibleMonthDueTasksByDay}
            selectedDate={selectedDate}
            selectedDay={selectedDay}
            now={now}
            timeFormat={preferences.timeFormat}
            onSelectDate={onSelectDate}
            onChangeAnchor={onChangeAnchor}
            onAddDate={addOnDate}
            onPreviewEvent={previewEvent}
            onEditTask={onEditTask}
          />
        ) : (
        <div
          className={weekStyles.calendarWorkspace}
          data-task-panel={taskPanelOpen ? "open" : "closed"}
          data-discovery-panel={showUpcoming ? "open" : "closed"}
          data-day-focus={focusedDayIndex !== null || undefined}
        >
        <section
          className={weekStyles.calendarShell}
          data-day-focus={focusedDayIndex !== null || undefined}
          aria-label={focusedDayIndex === null ? "Week calendar" : selectedDay.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" }) + " calendar"}
          key={days[0].toISOString()}
        >
          <WeekCalendarRails
            days={days}
            now={now}
            selectedDayIndex={selectedDayIndex}
            focusedDayIndex={focusedDayIndex}
            desktopCalendarLayout={desktopCalendarLayout}
            visibleEntriesByDay={visibleEntriesByDay}
            visibleDueTasksByDay={visibleDueTasksByDay}
            classTasksByEntry={classTasksByEntry}
            showAllDayRail={
              desktopCalendarLayout
              || entriesByDay.some((entries) => entries.some((entry) => isAllDayLike(entry.start, entry.end)))
              || dueTasksByDay.some((tasksForDay) => tasksForDay.length > 0)
            }
            expandedAllDayDay={expandedAllDayDay}
            savingTaskId={savingTaskId}
            canToggleTask={Boolean(onToggleTask)}
            onWeekPointerDown={startWeekSwipe}
            onWeekPointerUp={finishWeekSwipe}
            onWeekPointerCancel={() => { swipeWeek.current = null; }}
            onSelectDay={selectDay}
            onOpenEntry={(entry: WeekEntry) => {
              if (entry.kind === "event") previewEvent(entry);
              else onEditTask?.(entry.taskId);
            }}
            onCompleteTask={completeCalendarTask}
            onEditTask={onEditTask}
            onToggleExpandedDay={(dayKey) => setExpandedAllDayDay((current) => current === dayKey ? null : dayKey)}
          />

          <WeekCalendarTimeline
            timelineScrollRef={timelineScroll}
            timelineRootRef={timelineRoot}
            dayColumnsRef={dayColumns}
            timelineHeight={timelineHeight}
            hourHeight={hourHeight}
            visibleWindow={visibleWindow}
            days={days}
            now={now}
            selectedDayIndex={selectedDayIndex}
            focusedDayIndex={focusedDayIndex}
            desktopCalendarLayout={desktopCalendarLayout}
            visibleEntriesByDay={visibleEntriesByDay}
            classTasksByEntry={classTasksByEntry}
            slotDraft={slotDraft}
            eventDraft={eventDraft}
            savingEventId={savingEventId}
            savingTaskId={savingTaskId}
            timeFormat={preferences.timeFormat}
            preferences={preferences}
            canToggleTask={Boolean(onToggleTask)}
            canRescheduleEvent={Boolean(onRescheduleEvent)}
            onScroll={() => eventPreview && setEventPreview(null)}
            onSlotPointerDown={startSlotPress}
            onSlotPointerMove={moveSlotPress}
            onSlotPointerUp={finishSlotPress}
            onSlotPointerCancel={cancelSlotPress}
            onCreateAtSlot={createAtSlot}
            onShowWholeDay={() => {
              setWholeDay(true);
              autoScrolledWeek.current = null;
            }}
            onStartEventGesture={beginEventGesture}
            onMoveEventGesture={moveEventGesture}
            onFinishEventGesture={finishEventGesture}
            onCancelEventGesture={cancelEventGesture}
            onPreviewEvent={previewEvent}
            onEditTask={onEditTask}
            onCompleteTask={completeCalendarTask}
          />

          <WeekDayAgenda
            now={now}
            selectedDay={selectedDay}
            entries={selectedEntries}
            tasks={selectedAgendaTasks}
            timeFormat={preferences.timeFormat}
            onAdd={() => addOnDate(selectedDay)}
            onPreviewEvent={previewEvent}
            onEditEvent={onEditEvent}
            onEditTask={onEditTask}
          />
        </section>
        {taskPanelOpen && focusedDayIndex === null && (
          <WeekTaskPanel
            selectedDay={selectedDay}
            filter={taskPanelFilter}
            onFilterChange={setTaskPanelFilter}
            tasks={taskPanelTasks}
            openTaskCount={openCalendarTasks.length}
            plannedTaskIds={plannedTaskIds}
            now={now}
            savingTaskId={savingTaskId}
            onAddTask={onAddTask}
            onCompleteTask={completeCalendarTask}
            onEditTask={onEditTask}
            onOpenTasks={onOpenTasks}
          />
        )}
        {showUpcoming && (
          <WeekDiscoveryPanel
            filter={upcomingFilter}
            onFilterChange={setUpcomingFilter}
            freeOnly={upcomingFreeOnly}
            onFreeOnlyChange={setUpcomingFreeOnly}
            loading={upcomingLoading}
            error={upcomingError}
            events={discoveryEvents}
            timeFormat={preferences.timeFormat}
            addingEventId={addingUpcomingId}
            canAdd={Boolean(onAddUpcomingEvent)}
            onClose={() => setShowUpcoming(false)}
            onSelectEvent={setSelectedUpcoming}
            onAddEvent={addUpcomingCandidate}
          />
        )}
        </div>
        )
      ) : (
        <WeekWorkloadView
          workload={workload}
          days={days}
          now={now}
          dailyCapacityMinutes={dailyCapacityMinutes}
          onSelectDate={onSelectDate}
        />
      )}

      {selectedUpcoming && (
        <WeekUpcomingPreviewSheet
          event={selectedUpcoming}
          timeFormat={preferences.timeFormat}
          error={upcomingError}
          addingEventId={addingUpcomingId}
          canAdd={Boolean(onAddUpcomingEvent)}
          onClose={() => setSelectedUpcoming(null)}
          onAdd={addUpcomingCandidate}
        />
      )}

      {eventPreview && (
        <WeekEventPreviewSheet
          entry={eventPreview.entry}
          openTasks={openCalendarTasks}
          now={now}
          timeFormat={preferences.timeFormat}
          savingTaskId={savingTaskId}
          onCreateClassTask={onCreateClassTask}
          canToggleTask={Boolean(onToggleTask)}
          onCompleteTask={completeCalendarTask}
          onEditTask={onEditTask}
          onOpenTasks={onOpenTasks}
          canRescheduleEvent={Boolean(onRescheduleEvent)}
          onEditEvent={onEditEvent}
          onClose={() => setEventPreview(null)}
        />
      )}
    </div>
  );
}
