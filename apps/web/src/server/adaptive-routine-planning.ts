import type { Routine } from "@lifeos/core";
import type { SchedulerWindow } from "@lifeos/scheduler";
import { selectAdaptiveRoutineCandidates } from "@lifeos/scheduler/adaptive-routine-policy";

type CalendarDate = { year: number; month: number; day: number };

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const created = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  formatterCache.set(timeZone, created);
  return created;
}

function zonedParts(instant: number, timeZone: string) {
  const values: Record<string, string> = {};
  for (const part of formatter(timeZone).formatToParts(new Date(instant))) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function calendarDateForInstant(instant: number, timeZone: string): CalendarDate {
  const { year, month, day } = zonedParts(instant, timeZone);
  return { year, month, day };
}

function addDays(date: CalendarDate, days: number): CalendarDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function dayNumber(date: CalendarDate): number {
  return Math.floor(Date.UTC(date.year, date.month - 1, date.day) / DAY_MS);
}

function weekday(date: CalendarDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

function monday(date: CalendarDate): CalendarDate {
  const day = weekday(date);
  return addDays(date, -(day === 0 ? 6 : day - 1));
}

function sameWeek(left: CalendarDate, right: CalendarDate): boolean {
  return dayNumber(monday(left)) === dayNumber(monday(right));
}

function dateKey(date: CalendarDate): string {
  return `${date.year.toString().padStart(4, "0")}-${date.month.toString().padStart(2, "0")}-${date.day.toString().padStart(2, "0")}`;
}

function parseTime(value: string): { hour: number; minute: number } {
  const match = TIME_PATTERN.exec(value);
  if (!match) return { hour: 12, minute: 0 };
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function zonedDateTimeToInstant(
  date: CalendarDate,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const target = Date.UTC(date.year, date.month - 1, date.day, hour, minute, 0, 0);
  let candidate = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedParts(candidate, timeZone);
    const represented = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0,
    );
    const adjustment = target - represented;
    if (adjustment === 0) break;
    candidate += adjustment;
  }
  return candidate;
}

function plannedDate(timing: NonNullable<Routine["planned"]>[number], timeZone: string): CalendarDate | null {
  const parsed = Date.parse(timing.start);
  return Number.isFinite(parsed) ? calendarDateForInstant(parsed, timeZone) : null;
}

function recoveryAllowsExisting(
  start: number,
  end: number,
  routine: Routine,
  recoveryHours: number,
): boolean {
  if (recoveryHours <= 0) return true;
  const recoveryMs = recoveryHours * HOUR_MS;
  return (routine.planned ?? []).every((timing) => {
    const existingStart = Date.parse(timing.start);
    const existingEnd = Date.parse(timing.end);
    if (!Number.isFinite(existingStart) || !Number.isFinite(existingEnd)) return true;
    return end + recoveryMs <= existingStart || start >= existingEnd + recoveryMs;
  });
}

/**
 * The current LifeOS planner requests one local day at a time. Adaptive routines use the
 * remaining days in that local Monday-Sunday week as a deterministic look-ahead set so a
 * non-preferred day is not chosen while enough preferred days remain available.
 */
export function shouldScheduleAdaptiveRoutineInWindow(
  routine: Routine,
  window: SchedulerWindow,
  timeZone: string,
): boolean {
  if (!routine.adaptive) return true;
  const windowStart = Date.parse(window.start);
  const windowEnd = Date.parse(window.end);
  if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart) return false;

  const today = calendarDateForInstant(windowStart, timeZone);
  const todayWeekday = weekday(today);
  if (!routine.daysOfWeek.includes(todayWeekday)) return false;

  const plannedThisWeek = (routine.planned ?? []).filter((timing) => {
    const date = plannedDate(timing, timeZone);
    return date ? sameWeek(date, today) : false;
  });
  const remaining = Math.max(0, routine.adaptive.timesPerWeek - plannedThisWeek.length);
  if (remaining === 0) return false;

  const alreadyPlannedDates = new Set(
    plannedThisWeek
      .map((timing) => plannedDate(timing, timeZone))
      .filter((date): date is CalendarDate => Boolean(date))
      .map(dateKey),
  );
  const daysUntilSunday = todayWeekday === 0 ? 0 : 7 - todayWeekday;
  const { hour, minute } = parseTime(routine.preferredWindow.start);
  const durationMs = Math.max(1, routine.estimatedMinutes) * 60_000;

  const candidates = Array.from({ length: daysUntilSunday + 1 }, (_, offset) => addDays(today, offset))
    .filter((date) => routine.daysOfWeek.includes(weekday(date)))
    .filter((date) => !alreadyPlannedDates.has(dateKey(date)))
    .map((date) => {
      const start = zonedDateTimeToInstant(date, hour, minute, timeZone);
      const end = start + durationMs;
      return {
        id: dateKey(date),
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
        dayOfWeek: weekday(date),
        availableMinutes: Math.max(routine.estimatedMinutes, 1),
      };
    })
    .filter((candidate) => recoveryAllowsExisting(
      Date.parse(candidate.start),
      Date.parse(candidate.end),
      routine,
      routine.adaptive?.recoveryHours ?? 0,
    ));

  if (candidates.length === 0) return false;
  const selection = selectAdaptiveRoutineCandidates(
    { ...routine.adaptive, timesPerWeek: Math.min(remaining, candidates.length) },
    candidates,
  );
  const todayKey = dateKey(today);
  return selection.selected.some((candidate) => candidate.id === todayKey);
}
