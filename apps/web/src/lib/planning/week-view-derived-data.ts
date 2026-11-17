import type { LifeOSSnapshot } from "@lifeos/core";
import { addDays, getWeekDays, isSameLocalDay, localDayTimestamp } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  smartFocusedDayWindow,
  WEEK_HOUR_HEIGHT,
  weekVisibleWindow,
} from "@/lib/planning/week-calendar-layout";
import { createWeekWorkloadSummary } from "@/lib/planning/week-mode";
import {
  matchesUpcomingFilter,
  upcomingAlreadyAdded,
  type UpcomingFilter,
} from "@/lib/planning/week-view-presentation";
import {
  buildClassTaskAssignments,
  buildRangeEntries,
  isClassEvent,
  isSleepTargetEvent,
  sortOpenCalendarTasks,
  type CalendarEventEntry,
} from "@/lib/planning/week-view-data";
import { planningDayHours, type LifeOSPreferences } from "@/lib/preferences/preferences";

const FULL_DAY_WINDOW = {
  startMinute: 0,
  endMinute: 24 * 60,
  hours: Array.from({ length: 24 }, (_, index) => index),
};

type WeekTaskPanelFilter = "selected" | "overdue" | "unscheduled";

interface DeriveWeekViewDataInput {
  data: LifeOSSnapshot;
  anchorDate: Date;
  days: Date[];
  selectedDayIndex: number;
  selectedDay: Date;
  now: Date;
  preferences: LifeOSPreferences;
  wholeDay: boolean;
  desktopCalendarLayout: boolean;
  timelineViewportHeight: number;
  calendarSearch: string;
  showUpcoming: boolean;
  upcomingEvents: UtdEventCandidate[];
  upcomingFilter: UpcomingFilter;
  upcomingFreeOnly: boolean;
  focusedDayIndex: number | null;
  taskPanelFilter: WeekTaskPanelFilter;
}

export function deriveWeekViewData({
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
}: DeriveWeekViewDataInput) {
  const weekEnd = addDays(days[6], 1);
  const calendarEvents = data.events.filter((event) => !isSleepTargetEvent(event.title));
  const { entriesByDay, sessions } = buildRangeEntries(data, calendarEvents, days, weekEnd);

  const workload = createWeekWorkloadSummary(
    { ...data, events: calendarEvents },
    anchorDate,
    preferences.weekStartsOn,
  );
  const dailyCapacityMinutes = planningDayHours(preferences) * 60;
  const baseVisibleWindow = wholeDay
    ? FULL_DAY_WINDOW
    : weekVisibleWindow(preferences.planningDayStart, preferences.planningDayEnd);

  const selectedEntries = entriesByDay[Math.min(selectedDayIndex, 6)] ?? [];
  const classEntries = entriesByDay
    .flat()
    .filter((entry): entry is CalendarEventEntry => entry.kind === "event" && isClassEvent(entry));
  const { classTasksByEntry, attachedClassTaskIds } = buildClassTaskAssignments(data.tasks, classEntries, days);

  const selectedDueTasks = data.tasks.filter((task) => (
    !task.completed
    && !attachedClassTaskIds.has(task.id)
    && task.due
    && isSameLocalDay(new Date(task.due), selectedDay)
  ));
  const selectedAgendaTasks = [
    ...new Map(
      [...selectedDueTasks, ...selectedEntries.flatMap((entry) => classTasksByEntry.get(entry.key) ?? [])]
        .map((task) => [task.id, task]),
    ).values(),
  ];

  const dueTasksByDay = days.map((day) => data.tasks.filter((task) => (
    !task.completed
    && !attachedClassTaskIds.has(task.id)
    && task.due
    && isSameLocalDay(new Date(task.due), day)
  )));
  const plannedTaskIds = new Set(sessions.map((session) => session.taskId));
  const openCalendarTasks = sortOpenCalendarTasks(data.tasks);

  const normalizedCalendarSearch = calendarSearch.trim().toLowerCase();
  const visibleEntriesByDay = normalizedCalendarSearch
    ? entriesByDay.map((entries) => entries.filter((entry) => (
      entry.title.toLowerCase().includes(normalizedCalendarSearch)
      || (entry.kind === "event" && (entry.category ?? "").toLowerCase().includes(normalizedCalendarSearch))
      || (
        entry.kind === "event"
        && isClassEvent(entry)
        && (classTasksByEntry.get(entry.key) ?? []).some((task) => task.title.toLowerCase().includes(normalizedCalendarSearch))
      )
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
        return Number.isFinite(start)
          && Number.isFinite(end)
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

  const upcomingByDay = days.map((day) => (
    filteredUpcomingEvents.filter((event) => isSameLocalDay(new Date(event.start), day))
  ));
  const focusedUpcomingEvents = focusedDayIndex === null ? [] : upcomingByDay[focusedDayIndex] ?? [];
  const upcomingVisibleCount = focusedDayIndex === null
    ? filteredUpcomingEvents.length
    : focusedUpcomingEvents.length;
  const discoveryEvents = focusedDayIndex === null ? filteredUpcomingEvents : focusedUpcomingEvents;

  const focusedRanges = focusedDayIndex === null
    ? []
    : [
      ...(entriesByDay[focusedDayIndex] ?? []).map((entry) => ({ start: entry.start, end: entry.end })),
      ...(isSameLocalDay(selectedDay, now)
        ? [{ start: now, end: new Date(now.getTime() + 30 * 60_000) }]
        : []),
    ];
  const visibleWindow = !wholeDay && focusedDayIndex !== null
    ? smartFocusedDayWindow(focusedRanges, baseVisibleWindow)
    : baseVisibleWindow;
  const visibleHourCount = Math.max(1, (visibleWindow.endMinute - visibleWindow.startMinute) / 60);
  const hourHeight = desktopCalendarLayout && focusedDayIndex !== null && timelineViewportHeight > 0
    ? Math.min(96, Math.max(WEEK_HOUR_HEIGHT, timelineViewportHeight / visibleHourCount))
    : WEEK_HOUR_HEIGHT;
  const timelineHeight = visibleHourCount * hourHeight;

  const taskPanelTasks = openCalendarTasks.filter((task) => {
    if (taskPanelFilter === "unscheduled") return !task.due;
    if (!task.due) return false;
    const due = new Date(task.due);
    if (taskPanelFilter === "overdue") return localDayTimestamp(due) < localDayTimestamp(now);
    return isSameLocalDay(due, selectedDay);
  });

  return {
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
  };
}

// Month cells expand six weeks of recurring events. Keep this independent of
// Week's clock, selected day, gestures and task-panel state so the normal
// mobile Schedule/Timeline path does not pay for a hidden month grid.
export function deriveWeekMonthData(
  data: LifeOSSnapshot,
  monthStart: Date,
  weekStartsOn: 0 | 1,
  calendarSearch: string,
) {
  const monthGridStart = getWeekDays(monthStart, weekStartsOn)[0];
  const monthDays = Array.from({ length: 42 }, (_, index) => addDays(monthGridStart, index));
  const monthGridEnd = addDays(monthGridStart, 42);
  const calendarEvents = data.events.filter((event) => !isSleepTargetEvent(event.title));
  const { entriesByDay: monthEntriesByDay } = buildRangeEntries(data, calendarEvents, monthDays, monthGridEnd);
  const monthDueTasksByDay = monthDays.map((day) => data.tasks.filter((task) => (
    !task.completed
    && task.due
    && isSameLocalDay(new Date(task.due), day)
  )));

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

  return { monthDays, visibleMonthEntriesByDay, visibleMonthDueTasksByDay };
}
