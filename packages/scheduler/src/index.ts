/**
 * Deterministic scheduling logic; no UI or network side effects.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
import {
  taskEffortSummary,
  type Event,
  type Routine,
  type Task,
  type TaskPriority,
  type WorkSession,
} from "@lifeos/core";

export interface SchedulerWindow {
  start: string;
  end: string;
}

export interface SchedulerRules {
  dayStartsAt: string;
  dayEndsAt: string;
  minimumBreakMinutes: number;
  workingWindows: Record<number, SchedulerWindow[]>;
  timeZone: string;
}

export interface SchedulerInput {
  window: SchedulerWindow;
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  workSessions: WorkSession[];
  rules: SchedulerRules;
}

export interface ProposedTimeBlock {
  id: string;
  entityId: string;
  entityType: "workSession" | "routine";
  taskId?: string;
  chunkIndex?: number;
  chunkCount?: number;
  start: string;
  end: string;
  reason: string;
}

export type UnscheduledReason =
  | "missing_estimate"
  | "invalid_estimate"
  | "invalid_deadline"
  | "deadline_before_window"
  | "no_planning_window"
  | "preferred_window_unavailable"
  | "insufficient_capacity";

export interface UnscheduledEntity {
  entityId: string;
  entityType: "task" | "routine";
  occurrenceDate?: string;
  reason: UnscheduledReason;
  detail: string;
}

export interface SchedulePlan {
  generatedAt: string;
  inputFingerprint: string;
  blocks: ProposedTimeBlock[];
  unscheduledEntityIds: string[];
  unscheduled: UnscheduledEntity[];
}

export interface DeterministicScheduler {
  createPlan(input: SchedulerInput): SchedulePlan;
}

export const DEFAULT_SCHEDULER_RULES: SchedulerRules = {
  dayStartsAt: "07:00",
  dayEndsAt: "22:00",
  minimumBreakMinutes: 10,
  workingWindows: {},
  timeZone: "UTC",
};

type SchedulingType = Task["schedulingType"];

type Interval = {
  start: number;
  end: number;
};

interface Candidate {
  key: string;
  entityId: string;
  entityType: "workSession" | "routine";
  taskId?: string;
  chunkIndex?: number;
  chunkCount?: number;
  occurrenceDate?: string;
  durationMs: number;
  schedulingType: SchedulingType;
  priorityRank: number;
  latestEnd: number;
  eligibleWindows: Interval[];
  preferredWindows: Interval[];
  reason: string;
}

interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

interface ZonedDateTimeParts extends CalendarDate {
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;
const zonedFormatterCache = new Map<string, Intl.DateTimeFormat>();

export const WORK_SESSION_CHUNK_POLICY = {
  preferredMinutes: 60,
  minimumMinutes: 30,
  maximumMinutes: 90,
} as const;

export function chunkWorkMinutes(totalMinutes: number): number[] {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return [];
  const total = Math.round(totalMinutes);
  if (total <= WORK_SESSION_CHUNK_POLICY.maximumMinutes) return [total];

  const minimumCount = Math.ceil(total / WORK_SESSION_CHUNK_POLICY.maximumMinutes);
  const maximumCount = Math.max(1, Math.floor(total / WORK_SESSION_CHUNK_POLICY.minimumMinutes));
  const preferredCount = Math.max(1, Math.round(total / WORK_SESSION_CHUNK_POLICY.preferredMinutes));
  const count = Math.min(maximumCount, Math.max(minimumCount, preferredCount));
  const base = Math.floor(total / count);
  const remainder = total % count;

  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

function parseInstant(value: string, label: string): number {
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) throw new RangeError(`${label} must be a valid ISO date-time`);
  return instant;
}

function parseMinutes(value: string, label: string): number {
  const match = TIME_PATTERN.exec(value);
  if (!match) throw new RangeError(`${label} must use HH:mm`);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new RangeError(`${label} must use a valid 24-hour time`);
  return hours * 60 + minutes;
}

function zonedFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = zonedFormatterCache.get(timeZone);
  if (cached) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    throw new RangeError("timeZone must be a valid IANA time zone");
  }
  zonedFormatterCache.set(timeZone, formatter);
  return formatter;
}

function zonedDateTimeParts(instant: number, timeZone: string): ZonedDateTimeParts {
  const values: Record<string, string> = {};
  for (const part of zonedFormatter(timeZone).formatToParts(new Date(instant))) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
    millisecond: new Date(instant).getUTCMilliseconds(),
  };
}

function calendarDateForInstant(instant: number, timeZone: string): CalendarDate {
  const { year, month, day } = zonedDateTimeParts(instant, timeZone);
  return { year, month, day };
}

function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function calendarDayNumber(date: CalendarDate): number {
  return Math.floor(Date.UTC(date.year, date.month - 1, date.day) / DAY_MS);
}

function dateKey(date: CalendarDate): string {
  return `${date.year.toString().padStart(4, "0")}-${date.month.toString().padStart(2, "0")}-${date.day.toString().padStart(2, "0")}`;
}

function dayOfWeek(date: CalendarDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

function mondayOfWeek(date: CalendarDate): CalendarDate {
  const weekday = dayOfWeek(date);
  return addCalendarDays(date, -(weekday === 0 ? 6 : weekday - 1));
}

function zonedDateTimeToInstant(
  date: CalendarDate,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  timeZone: string,
  label: string,
): number {
  const target = Date.UTC(date.year, date.month - 1, date.day, hour, minute, second, millisecond);
  let candidate = target;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedDateTimeParts(candidate, timeZone);
    const represented = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      parts.millisecond,
    );
    const adjustment = target - represented;
    if (adjustment === 0) break;
    candidate += adjustment;
  }

  const actual = zonedDateTimeParts(candidate, timeZone);
  if (
    actual.year !== date.year ||
    actual.month !== date.month ||
    actual.day !== date.day ||
    actual.hour !== hour ||
    actual.minute !== minute ||
    actual.second !== second ||
    actual.millisecond !== millisecond
  ) {
    throw new RangeError(`${label} is not a valid local time in ${timeZone}`);
  }
  return candidate;
}

function timeOnLocalDate(date: CalendarDate, hhmm: string, timeZone: string, label: string): number {
  const minutes = parseMinutes(hhmm, label);
  return zonedDateTimeToInstant(
    date,
    Math.floor(minutes / 60),
    minutes % 60,
    0,
    0,
    timeZone,
    label,
  );
}

function localDayInterval(date: CalendarDate, timeZone: string): Interval {
  const nextDate = addCalendarDays(date, 1);
  return {
    start: zonedDateTimeToInstant(date, 0, 0, 0, 0, timeZone, `start of ${dateKey(date)}`),
    end: zonedDateTimeToInstant(nextDate, 0, 0, 0, 0, timeZone, `start of ${dateKey(nextDate)}`),
  };
}

function localDatesOverlapping(bounds: Interval, timeZone: string): CalendarDate[] {
  const result: CalendarDate[] = [];
  let date = calendarDateForInstant(bounds.start, timeZone);
  while (true) {
    const day = localDayInterval(date, timeZone);
    if (day.start >= bounds.end) break;
    if (day.end > bounds.start) result.push(date);
    date = addCalendarDays(date, 1);
  }
  return result;
}

function clampInterval(interval: Interval, bounds: Interval): Interval | null {
  const start = Math.max(interval.start, bounds.start);
  const end = Math.min(interval.end, bounds.end);
  return end > start ? { start, end } : null;
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Interval[] = [];
  for (const interval of sorted) {
    const previous = merged[merged.length - 1];
    if (!previous || interval.start > previous.end) {
      merged.push({ ...interval });
    } else {
      previous.end = Math.max(previous.end, interval.end);
    }
  }
  return merged;
}

function planningWindowsForInput(input: SchedulerInput, bounds: Interval): Interval[] {
  if (input.rules.minimumBreakMinutes < 0 || !Number.isFinite(input.rules.minimumBreakMinutes)) {
    throw new RangeError("minimumBreakMinutes must be a non-negative number");
  }

  parseMinutes(input.rules.dayStartsAt, "dayStartsAt");
  parseMinutes(input.rules.dayEndsAt, "dayEndsAt");
  zonedFormatter(input.rules.timeZone);

  const windows: Interval[] = [];
  for (const date of localDatesOverlapping(bounds, input.rules.timeZone)) {
    const weekday = dayOfWeek(date);
    const hasConfiguredWindows = Object.prototype.hasOwnProperty.call(input.rules.workingWindows, weekday);
    const configured = hasConfiguredWindows
      ? input.rules.workingWindows[weekday]
      : [{ start: input.rules.dayStartsAt, end: input.rules.dayEndsAt }];

    for (const window of configured) {
      let start: number;
      let end: number;
      if (TIME_PATTERN.test(window.start) && TIME_PATTERN.test(window.end)) {
        const startMinutes = parseMinutes(window.start, `workingWindows[${weekday}].start`);
        const endMinutes = parseMinutes(window.end, `workingWindows[${weekday}].end`);
        start = timeOnLocalDate(date, window.start, input.rules.timeZone, `workingWindows[${weekday}].start`);
        const endDate = endMinutes <= startMinutes ? addCalendarDays(date, 1) : date;
        end = timeOnLocalDate(endDate, window.end, input.rules.timeZone, `workingWindows[${weekday}].end`);
      } else {
        start = parseInstant(window.start, `workingWindows[${weekday}].start`);
        end = parseInstant(window.end, `workingWindows[${weekday}].end`);
      }
      const clamped = clampInterval({ start, end }, bounds);
      if (clamped) windows.push(clamped);
    }
  }
  return mergeIntervals(windows);
}

function eventIntervals(event: Event, bounds: Interval, timeZone: string): Interval[] {
  const eventStart = parseInstant(event.start, `event ${event.id} start`);
  const eventEnd = parseInstant(event.end, `event ${event.id} end`);
  if (eventEnd <= eventStart) throw new RangeError(`event ${event.id} must end after it starts`);

  if (!event.recurrence) {
    const clamped = clampInterval({ start: eventStart, end: eventEnd }, bounds);
    return clamped ? [clamped] : [];
  }

  const intervalWeeks = Math.max(1, Math.trunc(event.recurrence.interval || 1));
  const baseDate = calendarDateForInstant(eventStart, timeZone);
  const weekdays = event.recurrence.daysOfWeek?.length
    ? [...new Set(event.recurrence.daysOfWeek)].sort((a, b) => a - b)
    : [dayOfWeek(baseDate)];
  const until = event.recurrence.until ? parseInstant(event.recurrence.until, `event ${event.id} recurrence until`) : Infinity;
  const duration = eventEnd - eventStart;
  const baseWeek = mondayOfWeek(baseDate);
  const eventParts = zonedDateTimeParts(eventStart, timeZone);
  const result: Interval[] = [];
  const occurrenceSearchBounds = { start: bounds.start - duration, end: bounds.end };

  for (const date of localDatesOverlapping(occurrenceSearchBounds, timeZone)) {
    if (!weekdays.includes(dayOfWeek(date))) continue;
    const weekDelta = Math.floor((calendarDayNumber(mondayOfWeek(date)) - calendarDayNumber(baseWeek)) / 7);
    if (weekDelta < 0 || weekDelta % intervalWeeks !== 0) continue;
    const start = zonedDateTimeToInstant(
      date,
      eventParts.hour,
      eventParts.minute,
      eventParts.second,
      eventParts.millisecond,
      timeZone,
      `event ${event.id} recurrence`,
    );
    if (start < eventStart || start > until) continue;
    const clamped = clampInterval({ start, end: start + duration }, bounds);
    if (clamped) result.push(clamped);
  }
  return result;
}

export function eventOverlapsWindow(
  event: Event,
  window: SchedulerWindow,
  timeZone = "UTC",
): boolean {
  const bounds = { start: parseInstant(window.start, "window start"), end: parseInstant(window.end, "window end") };
  if (bounds.end <= bounds.start) return false;
  return eventIntervals(event, bounds, timeZone).length > 0;
}

export function eventOccurrencesInWindow(
  event: Event,
  window: SchedulerWindow,
  timeZone = "UTC",
): SchedulerWindow[] {
  const bounds = { start: parseInstant(window.start, "window start"), end: parseInstant(window.end, "window end") };
  if (bounds.end <= bounds.start) return [];
  return eventIntervals(event, bounds, timeZone).map((interval) => ({
    start: new Date(interval.start).toISOString(),
    end: new Date(interval.end).toISOString(),
  }));
}

function workSessionIntervals(session: WorkSession, bounds: Interval): Interval[] {
  if (session.status !== "planned" && session.status !== "in_progress") return [];
  const start = parseInstant(session.plannedStart, `work session ${session.id} planned start`);
  const end = parseInstant(session.plannedEnd, `work session ${session.id} planned end`);
  if (end <= start) throw new RangeError(`work session ${session.id} must end after it starts`);
  const clamped = clampInterval({ start, end }, bounds);
  return clamped ? [clamped] : [];
}

function priorityRank(priority: TaskPriority): number {
  if (priority === "high") return 0;
  if (priority === "normal") return 1;
  return 2;
}

function intersectWindows(windows: Interval[], constraints: Interval[]): Interval[] {
  const result: Interval[] = [];
  for (const window of windows) {
    for (const constraint of constraints) {
      const clipped = clampInterval(window, constraint);
      if (clipped) result.push(clipped);
    }
  }
  return mergeIntervals(result);
}

function windowsForDate(windows: Interval[], date: CalendarDate, timeZone: string): Interval[] {
  const day = localDayInterval(date, timeZone);
  return windows.map((window) => clampInterval(window, day)).filter((window): window is Interval => Boolean(window));
}

function formatIso(instant: number): string {
  return new Date(instant).toISOString();
}

function addUnscheduled(
  unscheduled: UnscheduledEntity[],
  entityId: string,
  entityType: "task" | "routine",
  reason: UnscheduledReason,
  detail: string,
  occurrenceDate?: string,
): void {
  unscheduled.push({ entityId, entityType, occurrenceDate, reason, detail });
}

function taskCandidates(
  input: SchedulerInput,
  planningWindows: Interval[],
  bounds: Interval,
  unscheduled: UnscheduledEntity[],
): Candidate[] {
  const candidates: Candidate[] = [];
  for (const task of input.tasks.filter((item) => !item.completed)) {
    if (task.estimatedMinutes == null) {
      addUnscheduled(unscheduled, task.id, "task", "missing_estimate", "Task has no duration estimate.");
      continue;
    }
    if (!Number.isFinite(task.estimatedMinutes) || task.estimatedMinutes <= 0) {
      addUnscheduled(unscheduled, task.id, "task", "invalid_estimate", "Task estimate must be greater than zero minutes.");
      continue;
    }

    let due = bounds.end;
    if (task.due) {
      const parsed = Date.parse(task.due);
      if (!Number.isFinite(parsed)) {
        addUnscheduled(unscheduled, task.id, "task", "invalid_deadline", "Task due date is not a valid ISO date-time.");
        continue;
      }
      if (parsed <= bounds.start) {
        addUnscheduled(unscheduled, task.id, "task", "deadline_before_window", "Task is due before the planning window begins.");
        continue;
      }
      due = Math.min(parsed, bounds.end);
    }

    const effort = taskEffortSummary(task, input.workSessions);
    if (effort.remainingUnscheduledMinutes <= 0) continue;

    const eligibleWindows = planningWindows
      .map((window) => clampInterval(window, { start: bounds.start, end: due }))
      .filter((window): window is Interval => Boolean(window));
    if (eligibleWindows.length === 0) {
      addUnscheduled(unscheduled, task.id, "task", "no_planning_window", "No planning hours are left in this window before the task deadline.");
      continue;
    }

    const chunks = chunkWorkMinutes(effort.remainingUnscheduledMinutes);
    chunks.forEach((minutes, index) => {
      candidates.push({
        key: `task:${task.id}:chunk:${index + 1}:${chunks.length}`,
        entityId: task.id,
        entityType: "workSession",
        taskId: task.id,
        chunkIndex: index,
        chunkCount: chunks.length,
        durationMs: minutes * MINUTE_MS,
        schedulingType: task.schedulingType,
        priorityRank: priorityRank(task.priority),
        latestEnd: due,
        eligibleWindows,
        preferredWindows: [],
        reason: task.due
          ? `Work session ${index + 1} of ${chunks.length}; scheduled before ${formatIso(due)} using due-date and ${task.priority}-priority ordering.`
          : `Work session ${index + 1} of ${chunks.length}; scheduled using ${task.priority}-priority deterministic ordering.`,
      });
    });
  }
  return candidates;
}

function routineCandidates(
  input: SchedulerInput,
  planningWindows: Interval[],
  bounds: Interval,
  unscheduled: UnscheduledEntity[],
): Candidate[] {
  const candidates: Candidate[] = [];
  for (const routine of input.routines.filter((item) => item.active)) {
    if (!Number.isFinite(routine.estimatedMinutes) || routine.estimatedMinutes <= 0) {
      addUnscheduled(unscheduled, routine.id, "routine", "invalid_estimate", "Routine estimate must be greater than zero minutes.");
      continue;
    }

    const preferredStartMinutes = parseMinutes(routine.preferredWindow.start, `routine ${routine.id} preferred start`);
    const preferredEndMinutes = parseMinutes(routine.preferredWindow.end, `routine ${routine.id} preferred end`);

    for (const date of localDatesOverlapping(bounds, input.rules.timeZone)) {
      if (!routine.daysOfWeek.includes(dayOfWeek(date))) continue;
      const occurrenceDate = dateKey(date);
      const dayWindows = windowsForDate(planningWindows, date, input.rules.timeZone);
      if (dayWindows.length === 0) {
        addUnscheduled(
          unscheduled,
          routine.id,
          "routine",
          "no_planning_window",
          `No configured planning window exists on ${occurrenceDate}.`,
          occurrenceDate,
        );
        continue;
      }

      const preferredStart = timeOnLocalDate(
        date,
        routine.preferredWindow.start,
        input.rules.timeZone,
        `routine ${routine.id} preferred start`,
      );
      const preferredEndDate = preferredEndMinutes <= preferredStartMinutes ? addCalendarDays(date, 1) : date;
      const preferredEnd = timeOnLocalDate(
        preferredEndDate,
        routine.preferredWindow.end,
        input.rules.timeZone,
        `routine ${routine.id} preferred end`,
      );
      const preferredWindows = intersectWindows(dayWindows, [{ start: preferredStart, end: preferredEnd }]);
      const eligibleWindows = routine.schedulingType === "fixed" ? preferredWindows : dayWindows;
      if (eligibleWindows.length === 0) {
        addUnscheduled(
          unscheduled,
          routine.id,
          "routine",
          routine.schedulingType === "fixed" ? "preferred_window_unavailable" : "no_planning_window",
          routine.schedulingType === "fixed"
            ? `The fixed preferred window does not overlap configured planning time on ${occurrenceDate}.`
            : `No configured planning window exists on ${occurrenceDate}.`,
          occurrenceDate,
        );
        continue;
      }

      candidates.push({
        key: `routine:${routine.id}:${occurrenceDate}`,
        entityId: routine.id,
        entityType: "routine",
        occurrenceDate,
        durationMs: routine.estimatedMinutes * MINUTE_MS,
        schedulingType: routine.schedulingType,
        priorityRank: 1,
        latestEnd: Math.max(...eligibleWindows.map((window) => window.end)),
        eligibleWindows,
        preferredWindows,
        reason:
          preferredWindows.length > 0
            ? `Routine occurrence for ${occurrenceDate}; preferred window is attempted first.`
            : `Routine occurrence for ${occurrenceDate}; scheduled in available planning time.`,
      });
    }
  }
  return candidates;
}

function schedulingRank(type: SchedulingType): number {
  return type === "optional" ? 1 : 0;
}

function constraintRank(candidate: Candidate): number {
  if (candidate.entityType === "routine" && candidate.schedulingType === "fixed") return 0;
  return 1;
}

function mobilityRank(type: SchedulingType): number {
  if (type === "fixed") return 0;
  if (type === "flexible") return 1;
  return 2;
}

function compareCandidates(a: Candidate, b: Candidate): number {
  return (
    schedulingRank(a.schedulingType) - schedulingRank(b.schedulingType) ||
    constraintRank(a) - constraintRank(b) ||
    a.latestEnd - b.latestEnd ||
    a.priorityRank - b.priorityRank ||
    mobilityRank(a.schedulingType) - mobilityRank(b.schedulingType) ||
    a.key.localeCompare(b.key)
  );
}

function firstFit(
  windows: Interval[],
  occupied: Interval[],
  durationMs: number,
  breakMs: number,
): Interval | null {
  for (const window of windows.sort((a, b) => a.start - b.start || a.end - b.end)) {
    let cursor = window.start;
    const blocking = occupied
      .map((interval) => ({ start: interval.start - breakMs, end: interval.end + breakMs }))
      .filter((interval) => interval.end > window.start && interval.start < window.end)
      .sort((a, b) => a.start - b.start || a.end - b.end);

    for (const block of blocking) {
      if (cursor + durationMs <= Math.min(block.start, window.end)) {
        return { start: cursor, end: cursor + durationMs };
      }
      cursor = Math.max(cursor, block.end);
      if (cursor + durationMs > window.end) break;
    }
    if (cursor + durationMs <= window.end) return { start: cursor, end: cursor + durationMs };
  }
  return null;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

function fingerprint(value: unknown): string {
  const source = stableStringify(value);
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= BigInt(source.charCodeAt(index));
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, "0");
}

function uniqueIds(unscheduled: UnscheduledEntity[]): string[] {
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of unscheduled) {
    if (!seen.has(item.entityId)) {
      seen.add(item.entityId);
      ids.push(item.entityId);
    }
  }
  return ids;
}

export class DeterministicTimeBlockScheduler implements DeterministicScheduler {
  createPlan(input: SchedulerInput): SchedulePlan {
    const start = parseInstant(input.window.start, "scheduler window start");
    const end = parseInstant(input.window.end, "scheduler window end");
    if (end <= start) throw new RangeError("scheduler window must end after it starts");
    const bounds = { start, end };
    const planningWindows = planningWindowsForInput(input, bounds);
    const unscheduled: UnscheduledEntity[] = [];
    const inputFingerprint = fingerprint(input);
    const breakMs = input.rules.minimumBreakMinutes * MINUTE_MS;

    const occupied = mergeIntervals(
      [
        ...input.events.flatMap((event) => eventIntervals(event, bounds, input.rules.timeZone)),
        ...input.workSessions.flatMap((session) => workSessionIntervals(session, bounds)),
      ],
    );
    const candidates = [
      ...taskCandidates(input, planningWindows, bounds, unscheduled),
      ...routineCandidates(input, planningWindows, bounds, unscheduled),
    ].sort(compareCandidates);

    const blocks: ProposedTimeBlock[] = [];
    for (const candidate of candidates) {
      const preferredFit =
        candidate.schedulingType !== "fixed" && candidate.preferredWindows.length > 0
          ? firstFit(candidate.preferredWindows, occupied, candidate.durationMs, breakMs)
          : null;
      const fit = preferredFit ?? firstFit(candidate.eligibleWindows, occupied, candidate.durationMs, breakMs);
      if (!fit) {
        const fixedRoutine = candidate.entityType === "routine" && candidate.schedulingType === "fixed";
        addUnscheduled(
          unscheduled,
          candidate.entityId,
          candidate.entityType === "workSession" ? "task" : "routine",
          fixedRoutine ? "preferred_window_unavailable" : "insufficient_capacity",
          fixedRoutine
            ? `The fixed preferred window on ${candidate.occurrenceDate} does not have ${candidate.durationMs / MINUTE_MS} free minutes.`
            : `No conflict-free ${candidate.durationMs / MINUTE_MS}-minute block fits in eligible planning time.`,
          candidate.occurrenceDate,
        );
        continue;
      }

      occupied.push(fit);
      occupied.sort((a, b) => a.start - b.start || a.end - b.end);
      const startIso = formatIso(fit.start);
      const endIso = formatIso(fit.end);
      const usedPreferredWindow =
        candidate.entityType === "routine" &&
        (candidate.schedulingType === "fixed" || preferredFit !== null);
      const reason = usedPreferredWindow
        ? `Routine occurrence for ${candidate.occurrenceDate}; scheduled inside its preferred window.`
        : candidate.entityType === "routine" && candidate.preferredWindows.length > 0
          ? `Routine occurrence for ${candidate.occurrenceDate}; preferred time was unavailable, so the earliest eligible fallback was used.`
          : candidate.reason;
      const blockFingerprint = fingerprint(`${inputFingerprint}:${candidate.key}:${startIso}:${endIso}`);
      blocks.push({
        id: `block-${blockFingerprint}`,
        entityId: candidate.entityType === "workSession" ? `session-${blockFingerprint}` : candidate.entityId,
        entityType: candidate.entityType,
        ...(candidate.taskId ? { taskId: candidate.taskId } : {}),
        ...(candidate.chunkIndex !== undefined ? { chunkIndex: candidate.chunkIndex } : {}),
        ...(candidate.chunkCount !== undefined ? { chunkCount: candidate.chunkCount } : {}),
        start: startIso,
        end: endIso,
        reason,
      });
    }

    blocks.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.id.localeCompare(b.id));
    unscheduled.sort((a, b) =>
      (a.occurrenceDate ?? "").localeCompare(b.occurrenceDate ?? "") ||
      a.entityType.localeCompare(b.entityType) ||
      a.entityId.localeCompare(b.entityId) ||
      a.reason.localeCompare(b.reason),
    );

    return {
      generatedAt: formatIso(start),
      inputFingerprint,
      blocks,
      unscheduledEntityIds: uniqueIds(unscheduled),
      unscheduled,
    };
  }
}

export function createSchedulePlan(input: SchedulerInput): SchedulePlan {
  return new DeterministicTimeBlockScheduler().createPlan(input);
}

export const deterministicScheduler: DeterministicScheduler = new DeterministicTimeBlockScheduler();
