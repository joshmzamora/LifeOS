import type { PlannedTiming, Routine } from "@lifeos/core";
import type { SchedulerWindow } from "@lifeos/scheduler";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

interface LocalDateParts {
  year: number;
  month: number;
  day: number;
  weekday: number;
}

function localDateParts(value: string | number, timeZone: string): LocalDateParts {
  const instant = typeof value === "number" ? value : Date.parse(value);
  const date = new Date(instant);
  const pieces: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date)) {
    if (part.type !== "literal") pieces[part.type] = part.value;
  }
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    year: Number(pieces.year),
    month: Number(pieces.month),
    day: Number(pieces.day),
    weekday: Math.max(0, weekdayNames.indexOf(pieces.weekday)),
  };
}

function dateNumber(parts: Pick<LocalDateParts, "year" | "month" | "day">): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}

function mondayDateNumber(parts: LocalDateParts): number {
  const offset = parts.weekday === 0 ? 6 : parts.weekday - 1;
  return dateNumber(parts) - offset;
}

function sameLocalWeek(instant: string, reference: LocalDateParts, timeZone: string): boolean {
  const parts = localDateParts(instant, timeZone);
  return mondayDateNumber(parts) === mondayDateNumber(reference);
}

function occurrenceStarts(timings: PlannedTiming[], timeZone: string, reference: LocalDateParts): number[] {
  return timings
    .filter((timing) => sameLocalWeek(timing.start, reference, timeZone))
    .map((timing) => Date.parse(timing.start))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
}

function recoveryAllowsDay(
  dayNumber: number,
  committedStarts: number[],
  recoveryHours: number,
): boolean {
  if (recoveryHours <= 0) return true;
  const candidateNoon = dayNumber * DAY_MS + 12 * HOUR_MS;
  const recoveryMs = recoveryHours * HOUR_MS;
  return committedStarts.every((start) => Math.abs(candidateNoon - start) >= recoveryMs);
}

function eligibleWeekdays(routine: Routine): number[] {
  const avoided = new Set(routine.adaptive?.avoidDays ?? []);
  return [...new Set(routine.daysOfWeek)]
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6 && !avoided.has(day))
    .sort((a, b) => a - b);
}

function futureEligibleDays(
  routine: Routine,
  current: LocalDateParts,
  committedStarts: number[],
): Array<{ weekday: number; dateNumber: number; preferred: boolean }> {
  const weekdays = new Set(eligibleWeekdays(routine));
  const preferred = new Set(routine.adaptive?.preferredDays ?? []);
  const monday = mondayDateNumber(current);
  const currentWeekIndex = current.weekday === 0 ? 6 : current.weekday - 1;
  const recoveryHours = routine.adaptive?.recoveryHours ?? 0;
  const result: Array<{ weekday: number; dateNumber: number; preferred: boolean }> = [];
  for (let weekIndex = currentWeekIndex; weekIndex < 7; weekIndex += 1) {
    const weekday = (weekIndex + 1) % 7;
    const candidateDayNumber = monday + weekIndex;
    if (!weekdays.has(weekday)) continue;
    if (!recoveryAllowsDay(candidateDayNumber, committedStarts, recoveryHours)) continue;
    result.push({
      weekday,
      dateNumber: candidateDayNumber,
      preferred: preferred.has(weekday),
    });
  }
  return result;
}

export interface AdaptiveRoutineDecision {
  includeToday: boolean;
  remainingTarget: number;
  committedThisWeek: number;
  reason: string;
}

export function adaptiveRoutineDecision(
  routine: Routine,
  window: SchedulerWindow,
  timeZone: string,
): AdaptiveRoutineDecision {
  if (!routine.adaptive) {
    return {
      includeToday: true,
      remainingTarget: 0,
      committedThisWeek: 0,
      reason: "Legacy routine uses exact weekday behavior.",
    };
  }

  const reference = localDateParts(window.start, timeZone);
  const committedStarts = occurrenceStarts(routine.planned ?? [], timeZone, reference);
  const committedThisWeek = committedStarts.length;
  const remainingTarget = Math.max(0, routine.adaptive.timesPerWeek - committedThisWeek);
  if (remainingTarget === 0) {
    return {
      includeToday: false,
      remainingTarget,
      committedThisWeek,
      reason: "Weekly target is already satisfied.",
    };
  }

  const todayWeekday = reference.weekday;
  const eligible = eligibleWeekdays(routine);
  if (!eligible.includes(todayWeekday)) {
    return {
      includeToday: false,
      remainingTarget,
      committedThisWeek,
      reason: "Today is not an eligible routine day.",
    };
  }

  const todayNumber = dateNumber(reference);
  if (!recoveryAllowsDay(todayNumber, committedStarts, routine.adaptive.recoveryHours ?? 0)) {
    return {
      includeToday: false,
      remainingTarget,
      committedThisWeek,
      reason: "Recovery spacing blocks another occurrence today.",
    };
  }

  const future = futureEligibleDays(routine, reference, committedStarts);
  const today = future.find((candidate) => candidate.dateNumber === todayNumber);
  if (!today) {
    return {
      includeToday: false,
      remainingTarget,
      committedThisWeek,
      reason: "Today is not viable after adaptive constraints.",
    };
  }

  if (today.preferred) {
    return {
      includeToday: true,
      remainingTarget,
      committedThisWeek,
      reason: "Today is a preferred day and the weekly target still needs occurrences.",
    };
  }

  const preferredLater = future.filter((candidate) => candidate.dateNumber > todayNumber && candidate.preferred).length;
  const allLater = future.filter((candidate) => candidate.dateNumber > todayNumber).length;
  const canWaitForPreferred = preferredLater >= remainingTarget;
  const mustUseToday = allLater < remainingTarget;
  return {
    includeToday: mustUseToday || !canWaitForPreferred,
    remainingTarget,
    committedThisWeek,
    reason: mustUseToday
      ? "Today is a fallback day because later eligible days are insufficient to meet the weekly target."
      : canWaitForPreferred
        ? "Enough preferred days remain later this week."
        : "Today is a fallback day needed because preferred days alone cannot meet the target.",
  };
}

export function routineForAdaptiveWindow(
  routine: Routine,
  window: SchedulerWindow,
  timeZone: string,
): Routine | null {
  if (!routine.adaptive) return routine;
  const decision = adaptiveRoutineDecision(routine, window, timeZone);
  if (!decision.includeToday) return null;
  const weekday = localDateParts(window.start, timeZone).weekday;
  return {
    ...routine,
    daysOfWeek: [weekday],
  };
}
