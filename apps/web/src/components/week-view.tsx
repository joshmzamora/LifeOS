"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import { ModalSheet } from "./modal-sheet";
import { displayDate } from "@/lib/dates/display-date";

import type { LifeOSSnapshot, SchedulingType, WorkSessionStatus } from "@lifeos/core";
import { ArrowRight, BarChart3, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Clock3, ListTodo, Pencil, Plus, Search, Sparkles, X } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { addDays, expandEvents, formatTime, getWeekDays, isSameLocalDay, toDateInputValue } from "@/lib/dates/calendar";
import {
  currentTimeTop,
  isAllDayLike,
  layoutTimedEntry,
  moveCalendarRange,
  resizeCalendarRange,
  smartFocusedDayWindow,
  WEEK_HOUR_HEIGHT,
  weekVisibleWindow,
} from "@/lib/planning/week-calendar-layout";
import { layoutUpcomingTimedEvents } from "@/lib/planning/upcoming-calendar-layout";
import { createWeekWorkloadSummary, type WeekMode } from "@/lib/planning/week-mode";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { fetchClientViewSnapshot, readClientViewSnapshot, UPCOMING_PREVIEW_CACHE } from "@/lib/integrations/utd/client-view-cache";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { planningDayHours } from "@/lib/preferences/preferences";
import weekStyles from "./week-view.module.css";
import workloadStyles from "./week-workload.module.css";

function isSleepTargetEvent(title: string): boolean {
  return /^sleep\s*[·•-]\s*target$/i.test(title.trim());
}

function calendarCategory(category: string): string {
  if (/class|academic|lecture|school|course/i.test(category)) return "class";
  if (/work|job|study/i.test(category)) return "work";
  if (/chore|clean|roommate/i.test(category)) return "chores";
  return "personal";
}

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

type CalendarEventEntry = {
  kind: "event";
  key: string;
  title: string;
  start: Date;
  end: Date;
  schedulingType: SchedulingType;
  eventId: string;
  category: string;
  notes?: string;
  recurring: boolean;
};

function isClassEvent(entry: CalendarEventEntry): boolean {
  return calendarCategory(entry.category) === "class"
    || /^[A-Z]{2,6}\s+\d[A-Z0-9]{2,3}\b/.test(entry.title.trim());
}

type WeekEntry =
  | CalendarEventEntry
  | {
      kind: "work";
      key: string;
      title: string;
      start: Date;
      end: Date;
      schedulingType: SchedulingType;
      status: WorkSessionStatus;
      taskId: string;
    };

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
  left: number;
  top: number;
};
type LaidOutWeekEntry = {
  entry: WeekEntry;
  lane: number;
  laneCount: number;
};

type UpcomingPreviewResponse = {
  events?: UtdEventCandidate[];
};

type UpcomingFilter = "all" | "career" | "engineering";

const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";
const WEEK_MODE_STORAGE_KEY = "lifeos.week-mode.v1";
const WEEK_WHOLE_DAY_STORAGE_KEY = "lifeos.week-whole-day.v1";
const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const SELECTED_DATE_HAS_TIME_KEY = "lifeos.selected-date-has-time.v1";
const SELECTED_DATE_DURATION_KEY = "lifeos.selected-date-duration-minutes.v1";
const SLOT_LONG_PRESS_MS = 420;
const EVENT_DRAG_LONG_PRESS_MS = 280;
const FULL_DAY_WINDOW = {
  startMinute: 0,
  endMinute: 24 * 60,
  hours: Array.from({ length: 24 }, (_, index) => index),
};

function sessionStatusLabel(status: WorkSessionStatus): string {
  if (status === "in_progress") return "In progress";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function loadStoredWeekAnchor(): Date | null {
  try {
    const stored = profileSessionStorage().getItem(WEEK_ANCHOR_STORAGE_KEY);
    if (!stored) return null;
    const date = new Date(stored);
    return Number.isFinite(date.getTime()) ? date : null;
  } catch {
    return null;
  }
}

function saveStoredWeekAnchor(date: Date): void {
  try {
    profileSessionStorage().setItem(WEEK_ANCHOR_STORAGE_KEY, date.toISOString());
  } catch {
    // Week restoration is optional.
  }
}

function initialWeekMode(): WeekMode {
  if (typeof window === "undefined") return "calendar";
  try {
    return profileLocalStorage().getItem(WEEK_MODE_STORAGE_KEY) === "workload" ? "workload" : "calendar";
  } catch {
    return "calendar";
  }
}

function saveWeekMode(mode: WeekMode): void {
  try {
    profileLocalStorage().setItem(WEEK_MODE_STORAGE_KEY, mode);
  } catch {
    // Display preference only.
  }
}

function initialWholeDay(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return profileLocalStorage().getItem(WEEK_WHOLE_DAY_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveWholeDay(value: boolean): void {
  try {
    profileLocalStorage().setItem(WEEK_WHOLE_DAY_STORAGE_KEY, String(value));
  } catch {
    // Display preference only.
  }
}

function saveAddContext(date: Date, hasTime: boolean, durationMinutes = 60): void {
  try {
    profileSessionStorage().setItem(SELECTED_DATE_STORAGE_KEY, date.toISOString());
    if (hasTime) {
      profileSessionStorage().setItem(SELECTED_DATE_HAS_TIME_KEY, "true");
      profileSessionStorage().setItem(SELECTED_DATE_DURATION_KEY, String(durationMinutes));
    } else {
      profileSessionStorage().removeItem(SELECTED_DATE_HAS_TIME_KEY);
      profileSessionStorage().removeItem(SELECTED_DATE_DURATION_KEY);
    }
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

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function taskCalendarLabel(task: LifeOSSnapshot["tasks"][number], now: Date): string {
  if (!task.due) return "No date";
  const due = new Date(task.due);
  const dueDay = startOfLocalDay(due);
  const today = startOfLocalDay(now);
  if (dueDay < today) return "Overdue";
  if (dueDay === today) return "Due today";
  return due.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" });
}

function classTaskCalendarLabel(task: LifeOSSnapshot["tasks"][number], now: Date): string {
  return task.due ? taskCalendarLabel(task, now) : "";
}

function taskClassTitle(task: LifeOSSnapshot["tasks"][number]): string | null {
  const match = task.notes?.match(/(?:^|\n)Class:\s*(.+?)(?:\n|$)/i);
  return match?.[1]?.trim() || null;
}

function courseCode(value: string): string | null {
  return value.trim().match(/^([A-Z]{2,6}\s+\d[A-Z0-9]{2,3})\b/i)?.[1]?.replace(/\s+/g, " ").toUpperCase() ?? null;
}

function sameCourse(taskClass: string, eventTitle: string): boolean {
  if (taskClass.trim().toLowerCase() === eventTitle.trim().toLowerCase()) return true;
  const taskCode = courseCode(taskClass);
  const eventCode = courseCode(eventTitle);
  return Boolean(taskCode && eventCode && taskCode === eventCode);
}

function matchesUpcomingFilter(event: UtdEventCandidate, filter: UpcomingFilter): boolean {
  if (filter === "all") return true;
  if (filter === "career") return event.sourceIds.includes("career-events");
  return event.sourceIds.some((id) => id === "ecs-events" || id === "research-events" || id === "innovation-events");
}

function comparableCalendarTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function upcomingAlreadyAdded(candidate: UtdEventCandidate, events: LifeOSSnapshot["events"]): boolean {
  const marker = `UTD event ID: ${candidate.externalId}`;
  const title = comparableCalendarTitle(candidate.title);
  const start = Date.parse(candidate.start);
  return events.some((event) => (
    event.notes?.includes(marker)
    || (comparableCalendarTitle(event.title) === title && Math.abs(Date.parse(event.start) - start) < 60_000)
  ));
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

function outlookWeekTitle(days: Date[]): string {
  const first = days[0];
  const last = days[6];
  if (first.getFullYear() !== last.getFullYear()) {
    return `${first.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })} – ${last.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}`;
  }
  if (first.getMonth() !== last.getMonth()) {
    return `${first.toLocaleDateString("en", { month: "short", day: "numeric" })} – ${last.toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" })}`;
  }
  return `${first.toLocaleDateString("en", { month: "long" })} ${first.getDate()}–${last.getDate()}, ${last.getFullYear()}`;
}

function weekRangeLabel(days: Date[]): string {
  return `${days[0].toLocaleDateString("en", { month: "short", day: "numeric" })}–${days[6].toLocaleDateString("en", { month: "short", day: "numeric" })}`;
}

function laneEntries(entries: WeekEntry[]): LaidOutWeekEntry[] {
  const sorted = [...entries].sort((left, right) => (
    left.start.getTime() - right.start.getTime()
    || left.end.getTime() - right.end.getTime()
    || left.key.localeCompare(right.key)
  ));
  const groups: WeekEntry[][] = [];
  let current: WeekEntry[] = [];
  let currentEnd = Number.NEGATIVE_INFINITY;

  for (const entry of sorted) {
    const start = entry.start.getTime();
    const end = Math.max(start + 60_000, entry.end.getTime());
    if (current.length === 0 || start < currentEnd) {
      current.push(entry);
      currentEnd = Math.max(currentEnd, end);
      continue;
    }
    groups.push(current);
    current = [entry];
    currentEnd = end;
  }
  if (current.length > 0) groups.push(current);

  return groups.flatMap((group) => {
    const laneEnds: number[] = [];
    const assigned = group.map((entry) => {
      const start = entry.start.getTime();
      const end = Math.max(start + 60_000, entry.end.getTime());
      let lane = laneEnds.findIndex((laneEnd) => laneEnd <= start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = end;
      return { entry, lane };
    });
    const laneCount = Math.max(1, laneEnds.length);
    return assigned.map(({ entry, lane }) => ({ entry, lane, laneCount }));
  });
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
  const [now, setNow] = useState(() => new Date());
  const [desktopCalendarLayout, setDesktopCalendarLayout] = useState(false);
  const [timelineViewportHeight, setTimelineViewportHeight] = useState(0);
  const [eventPreview, setEventPreview] = useState<EventPreview | null>(null);
  const [eventDraft, setEventDraft] = useState<EventDraft | null>(null);
  const [slotDraft, setSlotDraft] = useState<SlotDraft | null>(null);
  const [savingEventId, setSavingEventId] = useState<string | null>(null);
  const [savingTaskId, setSavingTaskId] = useState<string | null>(null);
  const [classTaskSaving, setClassTaskSaving] = useState(false);
  const [classTaskError, setClassTaskError] = useState<string | null>(null);
  const [calendarSearch, setCalendarSearch] = useState("");
  const [showUpcoming, setShowUpcoming] = useState(false);
  const [upcomingFilter, setUpcomingFilter] = useState<UpcomingFilter>("all");
  const [upcomingFreeOnly, setUpcomingFreeOnly] = useState(false);
  const [upcomingEvents, setUpcomingEvents] = useState<UtdEventCandidate[]>(() =>
    readClientViewSnapshot<UpcomingPreviewResponse>(UPCOMING_PREVIEW_CACHE.key, UPCOMING_PREVIEW_CACHE.maxAgeMs)?.events ?? []);
  const [upcomingLoading, setUpcomingLoading] = useState(false);
  const [selectedUpcoming, setSelectedUpcoming] = useState<UtdEventCandidate | null>(null);
  const [hoveredUpcomingId, setHoveredUpcomingId] = useState<string | null>(null);
  const [addingUpcomingId, setAddingUpcomingId] = useState<string | null>(null);
  const [upcomingError, setUpcomingError] = useState<string | null>(null);
  const [taskPanelOpen, setTaskPanelOpen] = useState(false);
  const [phoneCalendarView, setPhoneCalendarView] = useState<"agenda" | "timeline">("agenda");
  const [focusedDayIndex, setFocusedDayIndex] = useState<number | null>(null);
  const [taskPanelFilter, setTaskPanelFilter] = useState<"selected" | "overdue" | "unscheduled">("selected");
  const [expandedAllDayDay, setExpandedAllDayDay] = useState<string | null>(null);
  const [weekDirection, setWeekDirection] = useState<"forward" | "backward" | null>(null);
  const days = getWeekDays(anchorDate, preferences.weekStartsOn);
  const [uncontrolledDayIndex, setSelectedDayIndex] = useState(() => {
    const index = days.findIndex((day) => isSameLocalDay(day, selectedDate ?? new Date()));
    return index >= 0 ? index : 0;
  });
  // Keep the selected weekday stable when synced preferences reorder the week.
  const selectedDayIndex = selectedDate
    ? (selectedDate.getDay() - preferences.weekStartsOn + 7) % 7
    : uncontrolledDayIndex;
  const selectedDay = days[Math.min(selectedDayIndex, 6)] ?? days[0];
  const restoredAnchor = useRef(false);
  const desktopInitialFocusApplied = useRef(false);
  const timelineScroll = useRef<HTMLDivElement | null>(null);
  const timelineRoot = useRef<HTMLDivElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const classTaskInput = useRef<HTMLInputElement | null>(null);
  const dayColumns = useRef<HTMLDivElement | null>(null);
  const autoScrolledWeek = useRef<string | null>(null);
  const swipeWeek = useRef<SwipeWeekGesture | null>(null);
  const slotGesture = useRef<SlotGesture | null>(null);
  const eventGesture = useRef<EventGesture | null>(null);
  const eventDraftRef = useRef<EventDraft | null>(null);
  const suppressEventClick = useRef<string | null>(null);
  const weekDirectionTimer = useRef<number | undefined>(undefined);
  const weekEnd = addDays(days[6], 1);
  const calendarEvents = data.events.filter((event) => !isSleepTargetEvent(event.title));
  const monthStart = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1);
  const monthGridStart = getWeekDays(monthStart, preferences.weekStartsOn)[0];
  const monthDays = Array.from({ length: 42 }, (_, index) => addDays(monthGridStart, index));
  const monthGridEnd = addDays(monthGridStart, 42);
  const monthOccurrences = expandEvents(calendarEvents, monthGridStart, monthGridEnd);
  const occurrences = expandEvents(calendarEvents, days[0], weekEnd);
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const sessions = data.workSessions.filter((session) =>
    session.status !== "cancelled" &&
    Date.parse(session.plannedStart) < weekEnd.getTime() &&
    Date.parse(session.plannedEnd) > days[0].getTime());
  const monthSessions = data.workSessions.filter((session) =>
    session.status !== "cancelled" &&
    Date.parse(session.plannedStart) < monthGridEnd.getTime() &&
    Date.parse(session.plannedEnd) > monthGridStart.getTime());
  const monthEntriesByDay = monthDays.map((day) => {
    const events = monthOccurrences
      .filter((item) => isSameLocalDay(item.start, day))
      .map((item): WeekEntry => ({
        kind: "event",
        key: item.occurrenceId,
        title: item.title,
        start: item.start,
        end: item.end,
        schedulingType: item.schedulingType,
        eventId: item.eventId,
        category: item.category,
        notes: item.notes,
        recurring: Boolean(item.recurrence),
      }));
    const work = monthSessions
      .filter((session) => isSameLocalDay(new Date(session.plannedStart), day))
      .map((session): WeekEntry => ({
        kind: "work",
        key: session.id,
        title: tasks.get(session.taskId)?.title ?? "Task work session",
        start: new Date(session.plannedStart),
        end: new Date(session.plannedEnd),
        schedulingType: tasks.get(session.taskId)?.schedulingType ?? "flexible",
        status: session.status,
        taskId: session.taskId,
      }));
    return [...events, ...work].sort((left, right) =>
      left.start.getTime() - right.start.getTime()
      || left.end.getTime() - right.end.getTime()
      || left.key.localeCompare(right.key));
  });
  const monthDueTasksByDay = monthDays.map((day) => data.tasks.filter((task) => (
    !task.completed
    && task.due
    && isSameLocalDay(new Date(task.due), day)
  )));
  const workload = createWeekWorkloadSummary({ ...data, events: calendarEvents }, anchorDate, preferences.weekStartsOn);
  const dailyCapacityMinutes = planningDayHours(preferences) * 60;
  const baseVisibleWindow = wholeDay
    ? FULL_DAY_WINDOW
    : weekVisibleWindow(preferences.planningDayStart, preferences.planningDayEnd);
  const entriesByDay = days.map((day) => {
    const events = occurrences.filter((item) => isSameLocalDay(item.start, day)).map((item): WeekEntry => ({
      kind: "event",
      key: item.occurrenceId,
      title: item.title,
      start: item.start,
      end: item.end,
      schedulingType: item.schedulingType,
      eventId: item.eventId,
      category: item.category,
      notes: item.notes,
      recurring: Boolean(item.recurrence),
    }));
    const work = sessions.filter((session) => isSameLocalDay(new Date(session.plannedStart), day)).map((session): WeekEntry => ({
      kind: "work",
      key: session.id,
      title: tasks.get(session.taskId)?.title ?? "Task work session",
      start: new Date(session.plannedStart),
      end: new Date(session.plannedEnd),
      schedulingType: tasks.get(session.taskId)?.schedulingType ?? "flexible",
      status: session.status,
      taskId: session.taskId,
    }));
    return [...events, ...work].sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime() || a.key.localeCompare(b.key));
  });
  const selectedEntries = entriesByDay[Math.min(selectedDayIndex, 6)] ?? [];
  const classEntries = entriesByDay
    .flat()
    .filter((entry): entry is CalendarEventEntry => entry.kind === "event" && isClassEvent(entry));
  const classTasksByEntry = new Map<string, LifeOSSnapshot["tasks"][number][]>();
  const attachedClassTaskIds = new Set<string>();

  for (const task of data.tasks) {
    if (task.completed) continue;
    const linkedClass = taskClassTitle(task);
    if (!linkedClass) continue;
    const candidates = classEntries.filter((entry) => sameCourse(linkedClass, entry.title));
    if (candidates.length === 0) continue;
    const due = task.due && Number.isFinite(Date.parse(task.due)) ? new Date(task.due) : candidates[0].start;
    const dueDay = startOfLocalDay(due);
    const weekStartDay = startOfLocalDay(days[0]);
    const weekEndDay = startOfLocalDay(days[6]);
    if (task.due && (dueDay < weekStartDay || dueDay > weekEndDay)) continue;
    const chosen = [...candidates].sort((left, right) => {
      const leftDay = startOfLocalDay(left.start);
      const rightDay = startOfLocalDay(right.start);
      const distance = Math.abs(leftDay - dueDay) - Math.abs(rightDay - dueDay);
      if (distance !== 0) return distance;
      const leftBefore = leftDay <= dueDay ? 0 : 1;
      const rightBefore = rightDay <= dueDay ? 0 : 1;
      if (leftBefore !== rightBefore) return leftBefore - rightBefore;
      return left.start.getTime() - right.start.getTime();
    })[0];
    classTasksByEntry.set(chosen.key, [...(classTasksByEntry.get(chosen.key) ?? []), task]);
    attachedClassTaskIds.add(task.id);
  }

  for (const tasksForClass of classTasksByEntry.values()) {
    tasksForClass.sort((left, right) => {
      const leftDue = left.due ? Date.parse(left.due) : Number.POSITIVE_INFINITY;
      const rightDue = right.due ? Date.parse(right.due) : Number.POSITIVE_INFINITY;
      if (leftDue !== rightDue) return leftDue - rightDue;
      return left.title.localeCompare(right.title);
    });
  }

  const selectedDueTasks = data.tasks.filter((task) => (
    !task.completed
    && !attachedClassTaskIds.has(task.id)
    && task.due
    && isSameLocalDay(new Date(task.due), selectedDay)
  ));
  const selectedAgendaTasks = [...new Map([...selectedDueTasks, ...selectedEntries.flatMap(entry => classTasksByEntry.get(entry.key) ?? [])].map(task => [task.id, task])).values()];
  const dueTasksByDay = days.map((day) => data.tasks.filter((task) => (
    !task.completed
    && !attachedClassTaskIds.has(task.id)
    && task.due
    && isSameLocalDay(new Date(task.due), day)
  )));
  const plannedTaskIds = new Set(sessions.map((session) => session.taskId));
  const openCalendarTasks = data.tasks
    .filter((task) => !task.completed)
    .sort((left, right) => {
      const leftDue = left.due ? Date.parse(left.due) : Number.POSITIVE_INFINITY;
      const rightDue = right.due ? Date.parse(right.due) : Number.POSITIVE_INFINITY;
      if (leftDue !== rightDue) return leftDue - rightDue;
      if (left.priority !== right.priority) return left.priority === "high" ? -1 : right.priority === "high" ? 1 : 0;
      return left.title.localeCompare(right.title);
    });
  const normalizedCalendarSearch = calendarSearch.trim().toLowerCase();
  const visibleMonthEntriesByDay = normalizedCalendarSearch
    ? monthEntriesByDay.map((entries) => entries.filter((entry) => (
        entry.title.toLowerCase().includes(normalizedCalendarSearch)
        || (entry.kind === "event" && (entry.category ?? "").toLowerCase().includes(normalizedCalendarSearch))
      )))
    : monthEntriesByDay;
  const visibleMonthDueTasksByDay = normalizedCalendarSearch
    ? monthDueTasksByDay.map((tasksForDay) => tasksForDay.filter((task) => task.title.toLowerCase().includes(normalizedCalendarSearch)))
    : monthDueTasksByDay;
  const visibleEntriesByDay = normalizedCalendarSearch
    ? entriesByDay.map((entries) => entries.filter((entry) => (
        entry.title.toLowerCase().includes(normalizedCalendarSearch)
        || (entry.kind === "event" && (entry.category ?? "").toLowerCase().includes(normalizedCalendarSearch))
        || (entry.kind === "event" && isClassEvent(entry) && (classTasksByEntry.get(entry.key) ?? []).some((task) => task.title.toLowerCase().includes(normalizedCalendarSearch)))
      )))
    : entriesByDay;
  const visibleDueTasksByDay = normalizedCalendarSearch
    ? dueTasksByDay.map((tasksForDay) => tasksForDay.filter((task) => task.title.toLowerCase().includes(normalizedCalendarSearch)))
    : dueTasksByDay;
  const visibleUpcomingEvents = showUpcoming
    ? upcomingEvents
      .filter((event) => event.priority !== "skip")
      .filter((event) => !upcomingAlreadyAdded(event, data.events))
      .filter((event) => {
        const start = Date.parse(event.start);
        const end = Date.parse(event.end);
        return Number.isFinite(start) && Number.isFinite(end)
          && end > days[0].getTime()
          && start < weekEnd.getTime()
          && end >= now.getTime()
          && (!normalizedCalendarSearch || event.title.toLowerCase().includes(normalizedCalendarSearch));
      })
      .sort((left, right) => left.start.localeCompare(right.start))
    : [];
  const filteredUpcomingEvents = visibleUpcomingEvents
    .filter((event) => matchesUpcomingFilter(event, upcomingFilter))
    .filter((event) => {
      if (!upcomingFreeOnly || event.allDay) return true;
      const start = Date.parse(event.start);
      const end = Date.parse(event.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
      const dayIndex = days.findIndex((day) => isSameLocalDay(day, new Date(start)));
      if (dayIndex < 0) return true;
      return !(entriesByDay[dayIndex] ?? []).some((entry) => (
        entry.start.getTime() < end && entry.end.getTime() > start
      ));
    });
  const upcomingByDay = days.map((day) => filteredUpcomingEvents.filter((event) => isSameLocalDay(new Date(event.start), day)));
  const upcomingTimedLayoutByDay = upcomingByDay.map((eventsForDay) =>
    layoutUpcomingTimedEvents(eventsForDay.filter((event) => !event.allDay), 2));
  const focusedUpcomingEvents = focusedDayIndex === null ? [] : upcomingByDay[focusedDayIndex] ?? [];
  const upcomingVisibleCount = focusedDayIndex === null ? filteredUpcomingEvents.length : focusedUpcomingEvents.length;
  const discoveryEvents = focusedDayIndex === null ? filteredUpcomingEvents : focusedUpcomingEvents;
  const renderUpcomingInGrid = false;
  const focusedRanges = focusedDayIndex === null
    ? []
    : [
        ...(entriesByDay[focusedDayIndex] ?? []).map((entry) => ({ start: entry.start, end: entry.end })),
        ...(isSameLocalDay(selectedDay, now) ? [{ start: now, end: new Date(now.getTime() + 30 * 60_000) }] : []),
      ];
  const visibleWindow = !wholeDay && focusedDayIndex !== null
    ? smartFocusedDayWindow(focusedRanges, baseVisibleWindow)
    : baseVisibleWindow;
  const visibleHourCount = Math.max(1, (visibleWindow.endMinute - visibleWindow.startMinute) / 60);
  const hourHeight = desktopCalendarLayout && focusedDayIndex !== null && timelineViewportHeight > 0
    ? Math.min(96, Math.max(WEEK_HOUR_HEIGHT, timelineViewportHeight / visibleHourCount))
    : WEEK_HOUR_HEIGHT;
  const timelineHeight = visibleHourCount * hourHeight;
  const previewClassTasks = eventPreview && isClassEvent(eventPreview.entry)
    ? openCalendarTasks.filter((task) => {
        const linkedClass = taskClassTitle(task);
        return Boolean(linkedClass && sameCourse(linkedClass, eventPreview.entry.title));
      })
    : [];
  const taskPanelTasks = openCalendarTasks.filter((task) => {
    if (taskPanelFilter === "unscheduled") return !task.due;
    if (!task.due) return false;
    const due = new Date(task.due);
    if (taskPanelFilter === "overdue") return startOfLocalDay(due) < startOfLocalDay(now);
    return isSameLocalDay(due, selectedDay);
  });

  useEffect(() => {
    let active = true;
    void fetchClientViewSnapshot<UpcomingPreviewResponse>(
      UPCOMING_PREVIEW_CACHE.key,
      UPCOMING_PREVIEW_CACHE.url,
      UPCOMING_PREVIEW_CACHE,
    )
      .then((response) => {
        if (active) setUpcomingEvents(response.events ?? []);
      })
      .catch(() => {
        // Upcoming is prefetched quietly; surface an error only when the layer is visible.
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    if (!showUpcoming) {
      queueMicrotask(() => {
        if (!active) return;
        setUpcomingLoading(false);
        setUpcomingError(null);
      });
      return () => { active = false; };
    }
    if (upcomingEvents.length > 0) return () => { active = false; };
    queueMicrotask(() => {
      if (!active) return;
      setUpcomingLoading(true);
      setUpcomingError(null);
    });
    void fetchClientViewSnapshot<UpcomingPreviewResponse>(
      UPCOMING_PREVIEW_CACHE.key,
      UPCOMING_PREVIEW_CACHE.url,
      { ...UPCOMING_PREVIEW_CACHE, force: true },
    )
      .then((response) => {
        if (active) setUpcomingEvents(response.events ?? []);
      })
      .catch(() => {
        if (active) setUpcomingError("Upcoming events could not be loaded.");
      })
      .finally(() => {
        if (active) setUpcomingLoading(false);
      });
    return () => { active = false; };
  }, [showUpcoming, upcomingEvents.length]);

  useEffect(() => {
    const media = window.matchMedia("(min-width: 900px)");
    const sync = () => setDesktopCalendarLayout(media.matches);
    queueMicrotask(sync);
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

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
  }, [desktopCalendarLayout, selectedDayIndex]);

  useEffect(() => {
    if (!desktopCalendarLayout || focusedDayIndex === null) return;
    const measure = () => {
      const height = timelineScroll.current?.clientHeight ?? 0;
      setTimelineViewportHeight((current) => Math.abs(current - height) >= 1 ? height : current);
    };
    const frame = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [desktopCalendarLayout, focusedDayIndex, showUpcoming, wholeDay]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => () => {
    if (slotGesture.current) window.clearTimeout(slotGesture.current.timer);
    if (eventGesture.current?.timer) window.clearTimeout(eventGesture.current.timer);
    if (weekDirectionTimer.current !== undefined) window.clearTimeout(weekDirectionTimer.current);
  }, []);

  useEffect(() => {
    if (!eventPreview || !isClassEvent(eventPreview.entry)) return;
    const frame = window.requestAnimationFrame(() => {
      classTaskInput.current?.focus({ preventScroll: true });
      classTaskInput.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [eventPreview]);

  useEffect(() => {
    if (!desktopCalendarLayout) return;
    const handleKeyboard = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable));
      if (event.key === "/" && !typing) {
        event.preventDefault();
        searchInput.current?.focus();
        return;
      }
      if (typing) return;
      const key = event.key.toLowerCase();
      if (key === "t") document.querySelector<HTMLButtonElement>(".lifeos-outlook-today")?.click();
      if (key === "n") document.querySelector<HTMLButtonElement>(".lifeos-outlook-new-event")?.click();
      if (key === "[" || key === "]") {
        const navigation = document.querySelectorAll<HTMLButtonElement>(".lifeos-outlook-nav-button");
        navigation.item(key === "[" ? 0 : 1)?.click();
      }
    };
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, [desktopCalendarLayout]);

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

    const target = targetDate ?? selectedDate ?? selectedDay ?? anchorDate;
    onChangeAnchor(target);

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
    onChangeAnchor(addDays(anchorDate, offset * 7));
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

  function previewEvent(entry: CalendarEventEntry, element?: HTMLElement) {
    if (suppressEventClick.current === entry.eventId) {
      suppressEventClick.current = null;
      return;
    }
    const classEvent = isClassEvent(entry);
    if (window.matchMedia("(max-width: 720px)").matches && !classEvent) {
      onEditEvent(entry.eventId);
      return;
    }
    setClassTaskError(null);
    if (!element) {
      setEventPreview({ entry, left: 12, top: 12 });
      return;
    }
    const rect = element.getBoundingClientRect();
    const width = 310;
    const height = classEvent ? 360 : 236;
    let left = rect.right + 12;
    if (left + width > window.innerWidth - 12) left = rect.left - width - 12;
    setEventPreview({
      entry,
      left: clamp(left, 12, Math.max(12, window.innerWidth - width - 12)),
      top: clamp(rect.top, 12, Math.max(12, window.innerHeight - height - 12)),
    });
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

  async function submitClassTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eventPreview || !isClassEvent(eventPreview.entry) || !onCreateClassTask || classTaskSaving) return;
    const form = new FormData(event.currentTarget);
    const taskTitle = String(form.get("classTaskTitle") ?? "").trim();
    const dueDate = String(form.get("classTaskDue") ?? "").trim() || toDateInputValue(eventPreview.entry.start);
    if (!taskTitle) {
      setClassTaskError("Enter the assignment or thing you need to do.");
      return;
    }
    setClassTaskSaving(true);
    setClassTaskError(null);
    try {
      await onCreateClassTask(eventPreview.entry.title, taskTitle, dueDate);
      setEventPreview(null);
    } catch (error) {
      setClassTaskError(error instanceof Error ? error.message : "LifeOS could not add that class task.");
    } finally {
      setClassTaskSaving(false);
    }
  }

  async function addUpcomingCandidate(candidate: UtdEventCandidate) {
    if (!onAddUpcomingEvent || addingUpcomingId) return;
    setAddingUpcomingId(candidate.externalId);
    setUpcomingError(null);
    try {
      await onAddUpcomingEvent(candidate);
      setUpcomingEvents((events) => events.filter((event) => event.externalId !== candidate.externalId));
      setSelectedUpcoming((selected) => selected?.externalId === candidate.externalId ? null : selected);
    } catch (error) {
      setUpcomingError(error instanceof Error ? error.message : "That event could not be added.");
    } finally {
      setAddingUpcomingId(null);
    }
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

  const todayIndex = days.findIndex((day) => isSameLocalDay(day, now));
  const nowTopInRail = todayIndex >= 0 ? currentTimeTop(now, visibleWindow, hourHeight) : null;

  return (
    <div className={`view week-view ${weekStyles.root}`} data-week-calendar="true" data-phone-calendar-view={phoneCalendarView} data-outlook-calendar="true" data-calendar-scale={calendarScale} data-week-direction={weekDirection ?? undefined}>
      <div className="lifeos-outlook-calendar-toolbar" aria-label="Calendar commands">
        <div className="lifeos-outlook-ribbon" role="toolbar" aria-label="Calendar Home">
          <button className="lifeos-outlook-new-event" type="button" onClick={() => addOnDate(calendarScale === "month" ? (selectedDate ?? monthStart) : selectedDay)}>
            <Plus aria-hidden="true" size={16} /> New event
          </button>
          <span className="lifeos-outlook-toolbar-spacer" aria-hidden="true" />
          <div className="lifeos-outlook-search" data-active={Boolean(calendarSearch) || undefined}>
            <Search aria-hidden="true" size={15} />
            <input
              ref={searchInput}
              type="search"
              value={calendarSearch}
              onChange={(event) => setCalendarSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setCalendarSearch("");
                  event.currentTarget.blur();
                }
              }}
              placeholder={calendarScale === "month" ? "Search month" : "Search calendar"}
              aria-label={calendarScale === "month" ? "Search this month" : "Search this calendar"}
            />
            {calendarSearch && <button type="button" onClick={() => setCalendarSearch("")} aria-label="Clear calendar search"><X aria-hidden="true" size={13} /></button>}
          </div>
          {calendarScale === "week" && <button className="lifeos-outlook-upcoming-toggle" data-active={showUpcoming || undefined} type="button" onClick={toggleUpcomingOverlay} aria-pressed={showUpcoming} title="Upcoming events">
            <Sparkles aria-hidden="true" size={15} /> Upcoming{showUpcoming && upcomingVisibleCount > 0 ? ` · ${upcomingVisibleCount}` : ""}
          </button>}
          {calendarScale === "week" && (
            <button className="lifeos-outlook-task-toggle" data-active={taskPanelOpen || undefined} type="button" onClick={() => setTaskPanelOpen((open) => { const next = !open; if (next) setShowUpcoming(false); return next; })} aria-pressed={taskPanelOpen} title="Tasks">
              <ListTodo aria-hidden="true" size={15} /> Tasks
            </button>
          )}
        </div>
        <div className="lifeos-outlook-datebar" role="toolbar" aria-label={calendarScale === "month" ? "Month navigation" : "Week navigation"}>
          <button className="lifeos-outlook-today" type="button" onClick={jumpToday}>Today</button>
          <div className="lifeos-outlook-period-nav" role="group" aria-label={calendarScale === "month" ? "Change month" : "Change week"}>
            <button className="lifeos-outlook-nav-button" type="button" onClick={() => moveCalendarPeriod(-1)} aria-label={calendarScale === "month" ? "Previous month" : "Previous week"}><ChevronLeft aria-hidden="true" size={17} /></button>
            <button className="lifeos-outlook-nav-button" type="button" onClick={() => moveCalendarPeriod(1)} aria-label={calendarScale === "month" ? "Next month" : "Next week"}><ChevronRight aria-hidden="true" size={17} /></button>
          </div>
          <strong
            className="lifeos-outlook-date-title"
            data-week-title={outlookWeekTitle(days)}
            data-selected-title={selectedDay.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}
          >
            {calendarScale === "month" ? monthStart.toLocaleDateString("en", { month: "long", year: "numeric" }) : outlookWeekTitle(days)}
          </strong>
          <span className="lifeos-outlook-datebar-spacer" aria-hidden="true" />
          <label className="lifeos-outlook-view-menu-wrap">
            <select
              className="lifeos-outlook-view-menu"
              data-outlook-view-select="true"
              defaultValue="week"
              aria-label="Calendar view"
              onChange={(event) => {
                const next = event.target.value;
                if (next === "month") {
                  changeCalendarScale("month");
                  return;
                }
                changeCalendarScale("week");
              }}
            >
              <option value="day">Day</option>
              <option value="workweek">Work week</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
            <ChevronDown aria-hidden="true" size={14} />
          </label>
        </div>
      </div>

      <header className={`view-header week-header ${weekStyles.header}`}>
        <div className={weekStyles.headerCopy}>
          <p className="eyebrow">Calendar</p>
          <h1 aria-label={calendarScale === "month" ? monthStart.toLocaleDateString("en", { month: "long", year: "numeric" }) : weekTitle(days)}>
            <span className="week-title-full" aria-hidden="true">{calendarScale === "month" ? monthStart.toLocaleDateString("en", { month: "long", year: "numeric" }) : weekTitle(days)}</span>
            <span className="week-title-compact" aria-hidden="true">
              {(calendarScale === "month" ? monthStart : selectedDay).toLocaleDateString("en", { month: "long", year: "numeric" })}
            </span>
          </h1>
          <span className={weekStyles.range}>{calendarScale === "month" ? "Month view" : weekRangeLabel(days)}</span>
        </div>
        <div className={`week-controls ${weekStyles.controls}`}>
          <button type="button" onClick={() => calendarScale === "month" ? moveCalendarPeriod(-1) : moveWeek(-1)} aria-label={calendarScale === "month" ? "Previous month" : "Previous week"}><ChevronLeft aria-hidden="true" size={20} /></button>
          <button className={`today-jump ${weekStyles.todayJump}`} type="button" onClick={jumpToday}>Today</button>
          <button type="button" onClick={() => calendarScale === "month" ? moveCalendarPeriod(1) : moveWeek(1)} aria-label={calendarScale === "month" ? "Next month" : "Next week"}><ChevronRight aria-hidden="true" size={20} /></button>
          <button className={weekStyles.headerAdd} data-lifeos-calendar-add="true" type="button" onClick={() => addOnDate(calendarScale === "month" ? (selectedDate ?? monthStart) : selectedDay)} aria-label={`Add on ${(calendarScale === "month" ? (selectedDate ?? monthStart) : selectedDay).toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}><Plus aria-hidden="true" size={18} /></button>
        </div>
      </header>

      <div className={weekStyles.phoneControls} aria-label="Phone calendar controls">
        <div role="group" aria-label="Change calendar period">
          <button type="button" aria-label={calendarScale === "month" ? "Previous month" : "Previous week"} onClick={() => moveCalendarPeriod(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
          <button type="button" onClick={jumpToday}>Today</button>
          <button type="button" aria-label={calendarScale === "month" ? "Next month" : "Next week"} onClick={() => moveCalendarPeriod(1)}><ChevronRight size={20} aria-hidden="true" /></button>
        </div>
        <select aria-label="Phone calendar view" value={calendarScale === "month" ? "month" : phoneCalendarView} onChange={event => {
          const value = event.currentTarget.value;
          changeCalendarScale(value === "month" ? "month" : "week");
          if (value !== "month") setPhoneCalendarView(value as "agenda" | "timeline");
        }}><option value="agenda">Schedule</option><option value="timeline">Timeline</option><option value="month">Month</option></select>
      </div>

      <p className="calendar-key"><span data-category="class">Class</span><span data-category="work">Work</span><span data-category="task">Tasks</span><span data-category="personal">Personal</span><span data-category="chores">Chores</span><small>Open space is available time</small></p>
      <div className={weekStyles.viewOptions}>
        <div className={workloadStyles.modeSwitch} role="group" aria-label="Week view mode">
          <button type="button" data-active={mode === "calendar" && calendarScale === "week" && !wholeDay} onClick={() => changeCalendarScale("week")}><CalendarDays aria-hidden="true" size={15} /> Week</button>
          <button type="button" data-active={mode === "calendar" && calendarScale === "month"} onClick={() => changeCalendarScale("month")}><CalendarDays aria-hidden="true" size={15} /> Month</button>
          <button type="button" data-active={mode === "calendar" && calendarScale === "week" && wholeDay} onClick={() => changeCalendarRange(true)}><Clock3 aria-hidden="true" size={15} /> Full day</button>
          <button type="button" data-active={mode === "workload"} onClick={() => changeMode("workload")}><BarChart3 aria-hidden="true" size={15} /> Workload</button>
        </div>
        {calendarScale === "week" && <button className={weekStyles.upcomingInlineToggle} data-active={showUpcoming || undefined} type="button" onClick={toggleUpcomingOverlay} aria-pressed={showUpcoming}>
          <Sparkles aria-hidden="true" size={14} /> Upcoming{showUpcoming && upcomingVisibleCount > 0 ? ` · ${upcomingVisibleCount}` : ""}
        </button>}
      </div>
      {mode === "calendar" ? (
        calendarScale === "month" ? (
          <section className={weekStyles.monthView} aria-label={`${monthStart.toLocaleDateString("en", { month: "long", year: "numeric" })} month calendar`}>
            <div className={weekStyles.monthWeekdays} aria-hidden="true">
              {monthDays.slice(0, 7).map((day) => <span key={day.toISOString()}>{day.toLocaleDateString("en", { weekday: "short" })}</span>)}
            </div>
            <div className={weekStyles.monthGrid}>
              {monthDays.map((day, index) => {
                const entries = visibleMonthEntriesByDay[index] ?? [];
                const dueTasks = visibleMonthDueTasksByDay[index] ?? [];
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
                    className={weekStyles.monthDay}
                    data-outside-month={outsideMonth || undefined}
                    data-today={isSameLocalDay(day, now) || undefined}
                    data-past={startOfLocalDay(day) < startOfLocalDay(now) || undefined}
                    data-selected={selected || undefined}
                    key={day.toISOString()}
                    onDoubleClick={(event) => {
                      if (event.target !== event.currentTarget) return;
                      addOnDate(day);
                    }}
                  >
                    <button
                      type="button"
                      className={weekStyles.monthDayNumber}
                      aria-label={`Select ${day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}`}
                      onClick={() => {
                        onSelectDate(day);
                        if (day.getMonth() !== monthStart.getMonth()) onChangeAnchor(day);
                      }}
                    >
                      <span>{day.getDate()}</span>
                    </button>
                    <div className={weekStyles.monthItems}>
                      {visibleItems.map((item) => item.kind === "entry" ? (
                        <button
                          key={`month-entry-${item.entry.key}`}
                          type="button"
                          className={weekStyles.monthItem}
                          data-category={item.entry.kind === "work" ? "work" : calendarCategory(item.entry.category)}
                          onClick={(event) => item.entry.kind === "event"
                            ? previewEvent(item.entry, event.currentTarget)
                            : onEditTask?.(item.entry.taskId)}
                          title={item.entry.title}
                        >
                          <span>{isAllDayLike(item.entry.start, item.entry.end) ? "" : formatTime(item.entry.start, preferences.timeFormat)}</span>
                          <strong>{item.entry.title}</strong>
                        </button>
                      ) : (
                        <button
                          key={`month-task-${item.task.id}`}
                          type="button"
                          className={weekStyles.monthItem}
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
                          className={weekStyles.monthMore}
                          onClick={() => {
                            onSelectDate(day);
                            changeCalendarScale("week", day);
                          }}
                        >
                          +{hiddenCount} more
                        </button>
                      )}
                    </div>
                    <button type="button" className={weekStyles.monthAdd} onClick={() => addOnDate(day)} aria-label={`Add event on ${day.toLocaleDateString("en", { month: "long", day: "numeric" })}`}><Plus aria-hidden="true" size={13} /></button>
                  </div>
                );
              })}
            </div>
          </section>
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
          <div className={weekStyles.dayStrip} onPointerDown={startWeekSwipe} onPointerUp={finishWeekSwipe} onPointerCancel={() => { swipeWeek.current = null; }}>
            <div className={weekStyles.dayStripSpacer} aria-hidden="true" />
            {days.map((day, index) => {
              const entries = visibleEntriesByDay[index] ?? [];
              const hasFixed = entries.some((entry) => entry.schedulingType === "fixed");
              const hasFlexible = entries.some((entry) => entry.schedulingType !== "fixed");
              const hasTasks = visibleDueTasksByDay[index].length > 0
                || entries.some((entry) => entry.kind === "event" && (classTasksByEntry.get(entry.key)?.length ?? 0) > 0);
              return (
                <button
                    type="button"
                    className={weekStyles.dayTab}
                    data-selected={index === selectedDayIndex}
                    data-today={isSameLocalDay(day, now)}
                    data-past={startOfLocalDay(day) < startOfLocalDay(now) || undefined}
                    data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined}
                    data-focused={focusedDayIndex === index || undefined}
                    aria-pressed={index === selectedDayIndex}
                    aria-label={"Select " + day.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" })}
                    key={day.toISOString()}
                    onClick={() => selectDay(index)}
                  >
                  <span>{day.toLocaleDateString("en", { weekday: desktopCalendarLayout ? "short" : "narrow" })}</span>
                  <strong>{day.getDate()}</strong>
                  <i className={weekStyles.dayDots} aria-hidden="true">{hasFixed && <b data-type="fixed" />}{hasFlexible && <b data-type="flexible" />}{hasTasks && <b data-type="task" />}</i>
                </button>
              );
            })}
          </div>

          {(desktopCalendarLayout
            || entriesByDay.some((entries) => entries.some((entry) => isAllDayLike(entry.start, entry.end)))
            || dueTasksByDay.some((tasksForDay) => tasksForDay.length > 0)
            || (renderUpcomingInGrid && showUpcoming && upcomingByDay.some((events) => events.some((event) => event.allDay)))) && (
            <div className={weekStyles.allDayRail}>
              <span className={weekStyles.allDayLabel}>All day</span>
              <div className={weekStyles.allDayColumns}>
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
                    <div className={weekStyles.allDayColumn} data-selected={index === selectedDayIndex} data-past={startOfLocalDay(day) < startOfLocalDay(now) || undefined} data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined} data-focused={focusedDayIndex === index || undefined} key={day.toISOString()}>
                      {renderUpcomingInGrid && showUpcoming && (upcomingByDay[index] ?? []).filter((event) => event.allDay).slice(0, 1).map((event) => (
                        <div key={`upcoming-all-day-${event.externalId}`} className={weekStyles.upcomingAllDayGhost} title={event.title}>
                          <button type="button" className={weekStyles.upcomingGhostMain} onClick={() => setSelectedUpcoming(event)}>
                            <Sparkles aria-hidden="true" size={10} />
                            <strong>{event.title}</strong>
                          </button>
                          <button
                            type="button"
                            className={weekStyles.upcomingGhostAdd}
                            aria-label={`Add ${event.title} to Calendar`}
                            disabled={!onAddUpcomingEvent || addingUpcomingId === event.externalId}
                            onClick={() => void addUpcomingCandidate(event)}
                          >
                            {addingUpcomingId === event.externalId ? "…" : <Plus aria-hidden="true" size={11} />}
                          </button>
                        </div>
                      ))}
                      {visibleEvents.map((entry) => (
                        <button
                          key={entry.key}
                          type="button"
                          className={weekStyles.allDayEvent}
                          data-category={entry.kind === "work" ? "work" : calendarCategory(entry.category)}
                          data-type={entry.schedulingType}
                          onClick={(event) => entry.kind === "event" ? previewEvent(entry, event.currentTarget) : onEditTask?.(entry.taskId)}
                        >
                          {entry.title}
                        </button>
                      ))}
                      {visibleTasks.map((task) => (
                        <div className={weekStyles.allDayTask} data-calendar-task="true" data-category="task" key={`due-${task.id}`}>
                          <button type="button" className={weekStyles.taskCheck} disabled={!onToggleTask || savingTaskId === task.id} onClick={() => void completeCalendarTask(task.id)} aria-label={`Mark ${task.title} complete`}>
                            {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={12} />}
                          </button>
                          <button type="button" className={weekStyles.allDayTaskTitle} onClick={() => onEditTask?.(task.id)} title={task.title}>{task.title}</button>
                        </div>
                      ))}
                      {(hiddenCount > 0 || expanded) && (
                        <button type="button" className={weekStyles.allDayMore} onClick={() => setExpandedAllDayDay(expanded ? null : dayKey)}>
                          {expanded ? "Show less" : `+${hiddenCount} more`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div ref={timelineScroll} className={weekStyles.timelineScroll} onScroll={() => eventPreview && setEventPreview(null)}>
            <div ref={timelineRoot} className={weekStyles.timeline} style={{ height: timelineHeight, "--week-hour-height": hourHeight + "px" } as CSSProperties}>
              <div className={weekStyles.timeRail} aria-hidden="true">
                {visibleWindow.hours.map((hour, index) => <span key={hour} style={{ top: index * hourHeight }}>{hourLabel(hour, preferences)}</span>)}
                {nowTopInRail !== null && <strong className={weekStyles.nowTimeLabel} style={{ top: nowTopInRail }}>{formatTime(now, preferences.timeFormat)}</strong>}
              </div>
              <div ref={dayColumns} className={weekStyles.dayColumns}>
                {days.map((day, index) => {
                  const timedEntries = (visibleEntriesByDay[index] ?? []).filter((entry) => !isAllDayLike(entry.start, entry.end));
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
                      className={weekStyles.dayColumn}
                      data-selected={index === selectedDayIndex}
                      data-today={isSameLocalDay(day, now)}
                      data-past={startOfLocalDay(day) < startOfLocalDay(now) || undefined}
                      data-focus-hidden={focusedDayIndex !== null && focusedDayIndex !== index || undefined}
                      data-focused={focusedDayIndex === index || undefined}
                      data-upcoming-split={renderUpcomingInGrid && focusedDayIndex === index && showUpcoming && (((upcomingTimedLayoutByDay[index]?.layouts.length ?? 0) > 0) || ((upcomingTimedLayoutByDay[index]?.overflows.length ?? 0) > 0)) || undefined}
                      key={day.toISOString()}
                      style={{ height: timelineHeight }}
                      onPointerDown={(event) => startSlotPress(event, day)}
                      onPointerMove={moveSlotPress}
                      onPointerUp={finishSlotPress}
                      onPointerCancel={cancelSlotPress}
                      onDoubleClick={(event) => {
                        if (event.target !== event.currentTarget) return;
                        createAtSlot(day, event.currentTarget, event.clientY);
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
                            setWholeDay(true);
                            autoScrolledWeek.current = null;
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
                            setWholeDay(true);
                            autoScrolledWeek.current = null;
                          }}
                          aria-label={`Show ${hiddenLaterCount} later calendar item${hiddenLaterCount === 1 ? "" : "s"}`}
                        >
                          {hiddenLaterCount} later ↓
                        </button>
                      )}
                      {nowTop !== null && <div className={weekStyles.nowLine} style={{ top: nowTop }} aria-label={`Current time ${formatTime(now, preferences.timeFormat)}`}><span /></div>}
                      {slotDraft?.dayKey === day.toDateString() && <div className={weekStyles.slotCreateDraft} style={{ top: slotDraft.top, height: slotDraft.height }} aria-live="polite"><strong>New event</strong><span>{formatTime(slotDraft.start, preferences.timeFormat)}–{formatTime(slotDraft.end, preferences.timeFormat)}</span></div>}
                      {renderUpcomingInGrid && showUpcoming && (upcomingTimedLayoutByDay[index]?.layouts ?? []).map(({ event, lane, laneCount }) => {
                        const start = new Date(event.start);
                        const end = new Date(event.end);
                        const layout = layoutTimedEntry(start, end, visibleWindow, hourHeight);
                        if (!layout) return null;
                        const focused = focusedDayIndex === index;
                        const realEventsPresent = timedEntries.length > 0;
                        const regionLeft = focused ? 51 : realEventsPresent ? 54 : 5;
                        const regionWidth = focused ? 48 : realEventsPresent ? 43 : 90;
                        const laneWidth = focused ? regionWidth : regionWidth / Math.max(1, laneCount);
                        const tallEnoughForTime = layout.height >= 42;
                        const previewing = focused && hoveredUpcomingId === event.externalId;
                        return (
                          <Fragment key={`upcoming-${event.externalId}`}>
                            {previewing && (
                              <div
                                className={weekStyles.upcomingSchedulePreview}
                                style={{
                                  top: layout.top,
                                  height: Math.max(32, layout.height),
                                  left: "1%",
                                  width: "48%",
                                  zIndex: 22,
                                }}
                                aria-hidden="true"
                              >
                                <span>Preview</span>
                                <strong>{event.title}</strong>
                                <small>{formatTime(start, preferences.timeFormat)}–{formatTime(end, preferences.timeFormat)}</small>
                              </div>
                            )}
                            <div
                            className={weekStyles.upcomingGhostEvent}
                            data-tall={layout.height >= 58 || undefined}
                            data-day-focus={focused || undefined}
                            style={{
                              top: layout.top,
                              height: Math.max(32, layout.height),
                              left: focused ? `${regionLeft}%` : `${regionLeft + lane * laneWidth}%`,
                              width: focused ? `${laneWidth}%` : `calc(${laneWidth}% - 4px)`,
                              zIndex: 5 + lane,
                            }}
                            title={`${event.title} · ${formatTime(start, preferences.timeFormat)}–${formatTime(end, preferences.timeFormat)}`}
                            onPointerDown={(eventClick) => eventClick.stopPropagation()}
                            onDoubleClick={(eventClick) => eventClick.stopPropagation()}
                            onMouseEnter={() => focused && setHoveredUpcomingId(event.externalId)}
                            onMouseLeave={() => focused && setHoveredUpcomingId((current) => current === event.externalId ? null : current)}
                          >
                            <button
                              type="button"
                              className={weekStyles.upcomingGhostMain}
                              onClick={(eventClick) => {
                                eventClick.stopPropagation();
                                setSelectedUpcoming(event);
                              }}
                            >
                              <span className={weekStyles.upcomingGhostKicker}><Sparkles aria-hidden="true" size={9} /> {formatTime(start, preferences.timeFormat)}</span>
                              <strong>{event.title}</strong>
                              {tallEnoughForTime && <small>{formatTime(start, preferences.timeFormat)}–{formatTime(end, preferences.timeFormat)}</small>}
                            </button>
                            <button
                              type="button"
                              className={weekStyles.upcomingGhostAdd}
                              aria-label={`Add ${event.title} to Calendar`}
                              disabled={!onAddUpcomingEvent || addingUpcomingId === event.externalId}
                              onClick={(eventClick) => {
                                eventClick.stopPropagation();
                                void addUpcomingCandidate(event);
                              }}
                            >
                              {addingUpcomingId === event.externalId ? "…" : <Plus aria-hidden="true" size={12} />}
                            </button>
                          </div>
                          </Fragment>
                        );
                      })}
                      {renderUpcomingInGrid && showUpcoming && (upcomingTimedLayoutByDay[index]?.overflows ?? []).map((overflow) => {
                        const start = new Date(overflow.start);
                        const end = new Date(overflow.end);
                        const layout = layoutTimedEntry(start, end, visibleWindow, hourHeight);
                        const firstHidden = overflow.hiddenEvents[0];
                        if (!layout || !firstHidden) return null;
                        const focused = focusedDayIndex === index;
                        const realEventsPresent = timedEntries.length > 0;
                        const regionLeft = focused ? 51 : realEventsPresent ? 54 : 5;
                        const regionWidth = focused ? 48 : realEventsPresent ? 43 : 90;
                        const laneWidth = regionWidth / Math.max(1, overflow.laneCount);
                        return (
                          <button
                            key={`upcoming-overflow-${overflow.groupId}`}
                            type="button"
                            className={weekStyles.upcomingOverflowEvent}
                            data-day-focus={focused || undefined}
                            style={focused ? {
                              top: layout.top + 6,
                              height: 26,
                              left: "calc(99% - 92px)",
                              width: "84px",
                              zIndex: 12,
                            } : {
                              top: layout.top,
                              height: Math.max(32, layout.height),
                              left: `${regionLeft + overflow.lane * laneWidth}%`,
                              width: `calc(${laneWidth}% - 4px)`,
                              zIndex: 10,
                            }}
                            onPointerDown={(eventClick) => eventClick.stopPropagation()}
                            onDoubleClick={(eventClick) => eventClick.stopPropagation()}
                            onClick={(eventClick) => {
                              eventClick.stopPropagation();
                              setSelectedUpcoming(firstHidden);
                            }}
                            title={overflow.hiddenEvents.map((event) => event.title).join(", ")}
                          >
                            <strong>+{overflow.hiddenEvents.length}</strong>
                            <span>more</span>
                          </button>
                        );
                      })}
                      {laneEntries(timedEntries).map(({ entry, lane, laneCount }) => {
                        const layout = layoutTimedEntry(entry.start, entry.end, visibleWindow, hourHeight);
                        if (!layout) return null;
                        const laneOffset = Math.min(lane, 3) * 7;
                        const laneWidth = 100 / laneCount;
                        const hasFocusedUpcoming = focusedDayIndex === index
                          && renderUpcomingInGrid
                          && showUpcoming
                          && ((upcomingTimedLayoutByDay[index]?.layouts.length ?? 0) > 0 || (upcomingTimedLayoutByDay[index]?.overflows.length ?? 0) > 0);
                        const desktopPosition = hasFocusedUpcoming
                          ? laneCount > 1
                            ? { left: `calc(${lane * (48 / laneCount)}% + 1px)`, width: `calc(${48 / laneCount}% - 2px)` }
                            : { left: "1%", width: "48%" }
                          : desktopCalendarLayout && laneCount > 1
                            ? { left: `calc(${lane * laneWidth}% + 3px)`, width: `calc(${laneWidth}% - 6px)` }
                            : { left: `${4 + laneOffset}%`, width: `${92 - laneOffset}%` };
                        const directManipulation = entry.kind === "event" && Boolean(onRescheduleEvent) && !entry.recurring && !isClassEvent(entry);
                        const showTime = !desktopCalendarLayout || laneCount <= 2 || layout.height >= 80;
                        const showCategory = layout.height >= 54 && (!desktopCalendarLayout || laneCount === 1);
                        const classTasks = entry.kind === "event" && isClassEvent(entry) ? classTasksByEntry.get(entry.key) ?? [] : [];
                        const visibleClassTasks = classTasks.slice(0, 3);
                        const hiddenClassTasks = Math.max(0, classTasks.length - visibleClassTasks.length);
                        return (
                          <Fragment key={entry.key}>
                            <button
                              type="button"
                              className={`${weekStyles.timedEvent} ${entry.kind === "event" ? "week-native-event" : ""}`}
                              data-category={entry.kind === "work" ? "work" : calendarCategory(entry.category)}
                              data-calendar-task={entry.kind === "work" || undefined}
                              data-type={entry.schedulingType}
                              data-status={entry.kind === "work" ? entry.status : undefined}
                              data-direct-manipulation={directManipulation || undefined}
                              data-saving={entry.kind === "event" && savingEventId === entry.eventId || undefined}
                              data-clipped-start={layout.startsBeforeWindow}
                              data-clipped-end={layout.endsAfterWindow}
                              data-has-class-tasks={classTasks.length > 0 || undefined}
                              style={{ top: layout.top, height: layout.height, ...desktopPosition, zIndex: 2 + lane }}
                              title={`${entry.title} · ${formatTime(entry.start, preferences.timeFormat)}–${formatTime(entry.end, preferences.timeFormat)}`}
                              onPointerDown={(event) => entry.kind === "event" && beginEventGesture(event, entry, index, "move")}
                              onPointerMove={moveEventGesture}
                              onPointerUp={finishEventGesture}
                              onPointerCancel={cancelEventGesture}
                              onClick={(event) => entry.kind === "event" ? previewEvent(entry, event.currentTarget) : onEditTask?.(entry.taskId)}
                            >
                              <strong>{entry.title}</strong>
                              {showTime && <span>{formatTime(entry.start, preferences.timeFormat)}–{formatTime(entry.end, preferences.timeFormat)}</span>}
                              {showCategory && <small>{entry.kind === "work" ? sessionStatusLabel(entry.status) : calendarCategory(entry.category)}</small>}
                              {directManipulation && (
                                <i
                                  className="week-native-resize-handle"
                                  aria-hidden="true"
                                  onPointerDown={(event) => {
                                    event.stopPropagation();
                                    beginEventGesture(event, entry, index, "resize");
                                  }}
                                  onPointerMove={moveEventGesture}
                                  onPointerUp={finishEventGesture}
                                  onPointerCancel={cancelEventGesture}
                                />
                              )}
                            </button>
                            {entry.kind === "event" && classTasks.length > 0 && (
                              <div
                                className={weekStyles.classTaskStack}
                                style={{
                                  top: layout.top + Math.max(layout.height, 26) + 2,
                                  ...desktopPosition,
                                  zIndex: 8 + lane,
                                }}
                                data-class-task-count={classTasks.length}
                                onPointerDown={(event) => event.stopPropagation()}
                                onDoubleClick={(event) => event.stopPropagation()}
                              >
                                {visibleClassTasks.map((task) => (
                                  <div className={weekStyles.classTaskChild} key={task.id} data-overdue={taskCalendarLabel(task, now) === "Overdue" || undefined}>
                                    <button
                                      type="button"
                                      className={weekStyles.classTaskChildCheck}
                                      disabled={!onToggleTask || savingTaskId === task.id}
                                      onClick={() => void completeCalendarTask(task.id)}
                                      aria-label={`Mark ${task.title} complete`}
                                    >
                                      {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={10} />}
                                    </button>
                                    <button type="button" className={weekStyles.classTaskChildBody} onClick={() => onEditTask?.(task.id)} title={task.title}>
                                      <strong>{task.title}</strong>
                                      {classTaskCalendarLabel(task, now) && <span>{classTaskCalendarLabel(task, now)}</span>}
                                    </button>
                                  </div>
                                ))}
                                {hiddenClassTasks > 0 && (
                                  <button
                                    type="button"
                                    className={weekStyles.classTaskMore}
                                    onClick={(event) => previewEvent(entry, event.currentTarget)}
                                  >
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
                  <span>{formatTime(eventDraft.start, preferences.timeFormat)}–{formatTime(eventDraft.end, preferences.timeFormat)}</span>
                </div>
              )}
            </div>
          </div>

          <section className={weekStyles.dayAgenda} aria-label={`Agenda for ${selectedDay.toLocaleDateString()}`}>
            <header>
              <div><h2>{displayDate(selectedDay)}</h2></div>
              <button type="button" onClick={() => addOnDate(selectedDay)}><Plus aria-hidden="true" size={15} /> Add</button>
            </header>
            {selectedEntries.length === 0 && selectedAgendaTasks.length === 0 ? (
              <p className={weekStyles.agendaEmpty}>Nothing scheduled.</p>
            ) : (
              <div className={weekStyles.agendaList}>
                {selectedEntries.map((entry) => <button type="button" key={entry.key} onClick={() => entry.kind === "event" ? (isClassEvent(entry) ? previewEvent(entry) : onEditEvent(entry.eventId)) : onEditTask?.(entry.taskId)}>
                  <span>{isAllDayLike(entry.start, entry.end) ? "All day" : `${formatTime(entry.start, preferences.timeFormat)}–${formatTime(entry.end, preferences.timeFormat)}`}</span>
                  <strong>{entry.title}</strong>
                  <small>{entry.kind === "event" ? entry.category || "Event" : `${sessionStatusLabel(entry.status)} work`}</small>
                </button>)}
                {selectedAgendaTasks.map((task) => <button type="button" key={`due-${task.id}`} onClick={() => onEditTask?.(task.id)}>
                  <span>{task.due ? "Due" : "Task"}</span><strong>{task.title}</strong><small>{task.estimatedMinutes ? `${task.estimatedMinutes} min task` : "Estimate needed"}</small>
                </button>)}
              </div>
            )}
          </section>
        </section>
        {taskPanelOpen && focusedDayIndex === null && (
          <aside className={weekStyles.taskPanel} aria-label="Tasks synced with To Do">
            <header className={weekStyles.taskPanelHeader}>
              <div><span><ListTodo aria-hidden="true" size={15} /> Live with To Do</span><h2>Tasks</h2></div>
              {onAddTask && <button type="button" onClick={onAddTask}><Plus aria-hidden="true" size={15} /> Task</button>}
            </header>
            <div className={weekStyles.taskPanelFilters} role="tablist" aria-label="Task context">
              <button type="button" role="tab" aria-selected={taskPanelFilter === "selected"} data-active={taskPanelFilter === "selected" || undefined} onClick={() => setTaskPanelFilter("selected")}>
                {selectedDay.toLocaleDateString("en", { weekday: "short", day: "numeric" })}
              </button>
              <button type="button" role="tab" aria-selected={taskPanelFilter === "overdue"} data-active={taskPanelFilter === "overdue" || undefined} onClick={() => setTaskPanelFilter("overdue")}>Overdue</button>
              <button type="button" role="tab" aria-selected={taskPanelFilter === "unscheduled"} data-active={taskPanelFilter === "unscheduled" || undefined} onClick={() => setTaskPanelFilter("unscheduled")}>Unscheduled</button>
            </div>
            <p className={weekStyles.taskPanelIntro}>
              {taskPanelFilter === "selected"
                ? `Tasks due ${selectedDay.toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" })}.`
                : taskPanelFilter === "overdue"
                  ? "Past-due tasks that still need attention."
                  : "Open tasks without a due date yet."}
            </p>
            {taskPanelTasks.length === 0 ? (
              <div className={weekStyles.taskPanelEmpty}><Check aria-hidden="true" size={18} /><strong>Nothing here</strong><span>Switch task context or open To Do for the full list.</span></div>
            ) : (
              <ul className={weekStyles.taskPanelList}>
                {taskPanelTasks.slice(0, 6).map((task) => {
                  const dueLabel = taskCalendarLabel(task, now);
                  const overdue = dueLabel === "Overdue";
                  return (
                    <li key={task.id} data-overdue={overdue || undefined} data-calendar-task="true">
                      <button type="button" className={weekStyles.taskCheck} disabled={!onToggleTask || savingTaskId === task.id} onClick={() => void completeCalendarTask(task.id)} aria-label={`Mark ${task.title} complete`}>
                        {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={13} />}
                      </button>
                      <button type="button" className={weekStyles.taskPanelTask} onClick={() => onEditTask?.(task.id)}>
                        <strong>{task.title}</strong>
                        <span>{dueLabel}{plannedTaskIds.has(task.id) ? " · Planned" : task.estimatedMinutes ? ` · ${task.estimatedMinutes} min` : ""}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {openCalendarTasks.length > 0 && onOpenTasks && (
              <button type="button" className={weekStyles.taskPanelFooter} onClick={onOpenTasks}>
                <span>{openCalendarTasks.length > 6 ? `View all ${openCalendarTasks.length} tasks` : "Open To Do"}</span>
                <ArrowRight aria-hidden="true" size={15} />
              </button>
            )}
          </aside>
        )}
        {showUpcoming && (
          <aside className={weekStyles.discoveryPanel} aria-label="Discover events">
            <header className={weekStyles.discoveryHeader}>
              <div>
                <span><Sparkles aria-hidden="true" size={14} /> Optional</span>
                <h2>Discover</h2>
                <p>Browse ideas here. Nothing enters your calendar until you add it.</p>
              </div>
              <button type="button" onClick={() => setShowUpcoming(false)} aria-label="Close Discover"><X aria-hidden="true" size={16} /></button>
            </header>
            <div className={weekStyles.discoveryFilters} role="group" aria-label="Discover filters">
              {([["all", "All"], ["career", "Career"], ["engineering", "Engineering"]] as const).map(([value, label]) => (
                <button key={value} type="button" data-active={upcomingFilter === value || undefined} onClick={() => setUpcomingFilter(value)}>{label}</button>
              ))}
              <label data-active={upcomingFreeOnly || undefined}>
                <input type="checkbox" checked={upcomingFreeOnly} onChange={(event) => setUpcomingFreeOnly(event.target.checked)} />
                <span>Free time</span>
              </label>
            </div>
            {upcomingLoading || upcomingError ? (
              <p className={weekStyles.discoveryStatus} role={upcomingError ? "alert" : "status"}>{upcomingError ?? "Finding events…"}</p>
            ) : discoveryEvents.length === 0 ? (
              <div className={weekStyles.discoveryEmpty}><CalendarDays aria-hidden="true" size={18} /><strong>No suggestions this week</strong><span>Your personal calendar stays exactly as it is.</span></div>
            ) : (
              <ol className={weekStyles.discoveryList}>
                {discoveryEvents.slice(0, 12).map((event) => {
                  const start = new Date(event.start);
                  const end = new Date(event.end);
                  return (
                    <li key={event.externalId}>
                      <button type="button" className={weekStyles.discoveryEvent} onClick={() => setSelectedUpcoming(event)}>
                        <span>{start.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" })}</span>
                        <strong>{event.title}</strong>
                        <small>{event.allDay ? "All day" : `${formatTime(start, preferences.timeFormat)}–${formatTime(end, preferences.timeFormat)}`}{event.location ? ` · ${event.location}` : ""}</small>
                      </button>
                      <button
                        type="button"
                        className={weekStyles.discoveryAdd}
                        aria-label={`Add ${event.title} to Calendar`}
                        disabled={!onAddUpcomingEvent || addingUpcomingId === event.externalId}
                        onClick={() => void addUpcomingCandidate(event)}
                      >
                        {addingUpcomingId === event.externalId ? "…" : <Plus aria-hidden="true" size={14} />}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </aside>
        )}
        </div>
        )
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

      {selectedUpcoming && (
        <ModalSheet className={weekStyles.upcomingPreviewSheet} label={selectedUpcoming.title} onClose={() => setSelectedUpcoming(null)} busy={Boolean(addingUpcomingId)}>
          <div className={weekStyles.upcomingPreview}>
            <header>
              <div>
                <span>Upcoming event</span>
                <h2>{selectedUpcoming.title}</h2>
              </div>
              <button type="button" aria-label="Close upcoming event" onClick={() => setSelectedUpcoming(null)} disabled={Boolean(addingUpcomingId)}><X aria-hidden="true" size={16} /></button>
            </header>
            <div className={weekStyles.upcomingPreviewWhen}>
              <strong>{new Date(selectedUpcoming.start).toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" })}</strong>
              <span>{selectedUpcoming.allDay ? "All day" : `${formatTime(new Date(selectedUpcoming.start), preferences.timeFormat)}–${formatTime(new Date(selectedUpcoming.end), preferences.timeFormat)}`}</span>
              {selectedUpcoming.location && <span>{selectedUpcoming.location}</span>}
            </div>
            {upcomingError && <p role="alert">{upcomingError}</p>}
            <button type="button" className={weekStyles.upcomingPreviewAdd} onClick={() => void addUpcomingCandidate(selectedUpcoming)} disabled={!onAddUpcomingEvent || Boolean(addingUpcomingId)}>
              <Plus aria-hidden="true" size={14} /> {addingUpcomingId === selectedUpcoming.externalId ? "Adding…" : "Add to Calendar"}
            </button>
          </div>
        </ModalSheet>
      )}

      {eventPreview && (
        <ModalSheet
          className={`week-native-event-preview ${isClassEvent(eventPreview.entry) ? "week-native-class-preview" : ""}`}
          label={`${eventPreview.entry.title} event details`}
          onClose={() => setEventPreview(null)}
          busy={classTaskSaving}
        >
            <div className="week-native-event-preview-head">
              <span data-type={eventPreview.entry.schedulingType} />
              <div>
                <small>{eventPreview.entry.category || "Event"}</small>
                <strong>{eventPreview.entry.title}</strong>
              </div>
              <button type="button" onClick={() => setEventPreview(null)} aria-label="Close event preview" disabled={classTaskSaving}><X aria-hidden="true" size={15} /></button>
            </div>
            <p className="week-native-event-preview-time">
              {displayDate(eventPreview.entry.start)}
              <span>{formatTime(eventPreview.entry.start, preferences.timeFormat)}–{formatTime(eventPreview.entry.end, preferences.timeFormat)}</span>
            </p>
            {eventPreview.entry.notes && <p className="week-native-event-preview-notes">{eventPreview.entry.notes}</p>}
            {!isClassEvent(eventPreview.entry) && (
              <div className="week-native-event-preview-meta">
                <span>{eventPreview.entry.schedulingType}</span>
                {eventPreview.entry.recurring && <span>Repeats weekly</span>}
              </div>
            )}
            {isClassEvent(eventPreview.entry) ? (
              <section className={weekStyles.classTaskCapture}>
                <div className={weekStyles.classTaskCaptureHead}>
                  <div>
                    <strong>Add to To Do</strong>
                    <span>{previewClassTasks.length > 0 ? `${previewClassTasks.length} open item${previewClassTasks.length === 1 ? "" : "s"} for this class` : "New work will stay attached to this class on Calendar."}</span>
                  </div>
                </div>
                <form className={weekStyles.classTaskComposer} onSubmit={submitClassTask}>
                  <label className={weekStyles.classTaskTitle}>
                    <span>Task</span>
                    <input
                      ref={classTaskInput}
                      name="classTaskTitle"
                      autoFocus
                      autoComplete="off"
                      placeholder="Type an assignment, exam, or reminder…"
                      disabled={classTaskSaving}
                    />
                  </label>
                  <label className={weekStyles.classTaskDue}>
                    <span>Due</span>
                    <input
                      type="date"
                      name="classTaskDue"
                      defaultValue={toDateInputValue(eventPreview.entry.start)}
                      disabled={classTaskSaving}
                    />
                  </label>
                  {classTaskError && <p role="alert">{classTaskError}</p>}
                  <button type="submit" disabled={!onCreateClassTask || classTaskSaving}>
                    <Plus aria-hidden="true" size={14} /> {classTaskSaving ? "Adding…" : "Add"}
                  </button>
                </form>
                {previewClassTasks.length > 0 && (
                  <div className={weekStyles.classTaskOpenList}>
                    {previewClassTasks.slice(0, 4).map((task) => (
                      <div className={weekStyles.classTaskOpenRow} key={task.id}>
                        <button
                          type="button"
                          className={weekStyles.classTaskChildCheck}
                          disabled={!onToggleTask || savingTaskId === task.id}
                          onClick={() => void completeCalendarTask(task.id)}
                          aria-label={`Mark ${task.title} complete`}
                        >
                          {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={10} />}
                        </button>
                        <button type="button" onClick={() => onEditTask?.(task.id)}>
                          <strong>{task.title}</strong>
                          {classTaskCalendarLabel(task, now) && <span>{classTaskCalendarLabel(task, now)}</span>}
                        </button>
                      </div>
                    ))}
                    {previewClassTasks.length > 4 && onOpenTasks && (
                      <button type="button" className={weekStyles.classTaskOpenMore} onClick={onOpenTasks}>
                        View all {previewClassTasks.length}
                      </button>
                    )}
                  </div>
                )}
              </section>
            ) : (
              <>
                {!eventPreview.entry.recurring && onRescheduleEvent && <p className="week-native-event-preview-hint">Drag the event to move it. Drag its bottom edge to resize.</p>}
                {eventPreview.entry.recurring && <p className="week-native-event-preview-hint">Open Edit to change this repeating event safely.</p>}
                <button className="week-native-event-preview-edit" type="button" onClick={() => { const id = eventPreview.entry.eventId; setEventPreview(null); onEditEvent(id); }}>
                  <Pencil aria-hidden="true" size={14} /> Edit event
                </button>
              </>
            )}
        </ModalSheet>
      )}
    </div>
  );
}
