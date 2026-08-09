import type { Event, Routine, SchedulingType, Task, TaskPriority } from "@lifeos/core";

export interface SchedulerWindow {
  start: string;
  end: string;
}

export interface SchedulerRules {
  dayStartsAt: string;
  dayEndsAt: string;
  minimumBreakMinutes: number;
  defaultTaskMinutes: number;
  workingWindows: Record<number, SchedulerWindow[]>;
}

export interface SchedulerInput {
  window: SchedulerWindow;
  localDate: string;
  timeZone: string;
  planningInstant: string;
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  rules: SchedulerRules;
}

export interface ProposedTimeBlock {
  id: string;
  entityId: string;
  entityType: "task" | "routine";
  start: string;
  end: string;
  reason: string;
}

export interface SchedulePlan {
  generatedAt: string;
  inputFingerprint: string;
  blocks: ProposedTimeBlock[];
  unscheduledEntityIds: string[];
}

export interface DeterministicScheduler {
  createPlan(input: SchedulerInput): SchedulePlan;
}

export const DEFAULT_SCHEDULER_RULES: SchedulerRules = {
  dayStartsAt: "07:00",
  dayEndsAt: "22:00",
  minimumBreakMinutes: 10,
  defaultTaskMinutes: 30,
  workingWindows: {},
};

interface Interval {
  start: number;
  end: number;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function parseIso(value: string, field: string): number {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new Error(`${field} must be a valid ISO date`);
  return timestamp;
}

function parseLocalDate(value: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error("localDate must use YYYY-MM-DD");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error("localDate is not a valid calendar date");
  }
  return { year, month, day };
}

function parseClock(value: string, field: string): { hour: number; minute: number } {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`${field} must use HH:mm`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error(`${field} is outside a valid day`);
  return { hour, minute };
}

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (formatter) return formatter;

  formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

function getZonedParts(timestamp: number, timeZone: string): ZonedParts {
  const values: Partial<ZonedParts> = {};
  for (const part of getFormatter(timeZone).formatToParts(new Date(timestamp))) {
    if (part.type === "year") values.year = Number(part.value);
    if (part.type === "month") values.month = Number(part.value);
    if (part.type === "day") values.day = Number(part.value);
    if (part.type === "hour") values.hour = Number(part.value);
    if (part.type === "minute") values.minute = Number(part.value);
  }
  if (
    values.year === undefined ||
    values.month === undefined ||
    values.day === undefined ||
    values.hour === undefined ||
    values.minute === undefined
  ) {
    throw new Error(`Could not resolve local time in ${timeZone}`);
  }
  return values as ZonedParts;
}

function localDateString(parts: Pick<ZonedParts, "year" | "month" | "day">): string {
  return `${parts.year.toString().padStart(4, "0")}-${parts.month.toString().padStart(2, "0")}-${parts.day.toString().padStart(2, "0")}`;
}

function zonedDateTime(localDate: string, clock: string, timeZone: string): number {
  const { year, month, day } = parseLocalDate(localDate);
  const { hour, minute } = parseClock(clock, "clock");
  const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  let guess = desiredAsUtc;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = getZonedParts(guess, timeZone);
    const actualAsUtc = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const delta = desiredAsUtc - actualAsUtc;
    if (delta === 0) return guess;
    guess += delta;
  }

  const finalParts = getZonedParts(guess, timeZone);
  if (
    finalParts.year !== year ||
    finalParts.month !== month ||
    finalParts.day !== day ||
    finalParts.hour !== hour ||
    finalParts.minute !== minute
  ) {
    throw new Error(`Local time ${localDate} ${clock} does not exist in ${timeZone}`);
  }
  return guess;
}

function dayOfWeek(localDate: string): number {
  const { year, month, day } = parseLocalDate(localDate);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function startOfLocalWeekEpoch(localDate: string): number {
  const { year, month, day } = parseLocalDate(localDate);
  const epoch = Date.UTC(year, month - 1, day);
  const dayIndex = new Date(epoch).getUTCDay();
  const mondayOffset = dayIndex === 0 ? -6 : 1 - dayIndex;
  return epoch + mondayOffset * DAY_MS;
}

function clampInterval(interval: Interval, boundary: Interval): Interval | null {
  const start = Math.max(interval.start, boundary.start);
  const end = Math.min(interval.end, boundary.end);
  return start < end ? { start, end } : null;
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter((interval) => interval.start < interval.end)
    .sort((first, second) => first.start - second.start || first.end - second.end);
  const merged: Interval[] = [];

  for (const interval of sorted) {
    const previous = merged.at(-1);
    if (!previous || interval.start > previous.end) {
      merged.push({ ...interval });
      continue;
    }
    previous.end = Math.max(previous.end, interval.end);
  }
  return merged;
}

function intersectWindows(first: Interval[], second: Interval[]): Interval[] {
  const intersections: Interval[] = [];
  for (const left of first) {
    for (const right of second) {
      const overlap = clampInterval(left, right);
      if (overlap) intersections.push(overlap);
    }
  }
  return mergeIntervals(intersections);
}

function dailyWindow(localDate: string, window: SchedulerWindow, timeZone: string): Interval {
  const start = zonedDateTime(localDate, window.start, timeZone);
  const end = zonedDateTime(localDate, window.end, timeZone);
  if (end <= start) throw new Error("Daily scheduler windows must end after they start");
  return { start, end };
}

function workingIntervals(input: SchedulerInput, boundary: Interval): Interval[] {
  const localDay = dayOfWeek(input.localDate);
  const configured = input.rules.workingWindows[localDay];
  const windows = configured?.length
    ? configured
    : [{ start: input.rules.dayStartsAt, end: input.rules.dayEndsAt }];

  return windows
    .map((window) => clampInterval(dailyWindow(input.localDate, window, input.timeZone), boundary))
    .filter((interval): interval is Interval => interval !== null)
    .sort((first, second) => first.start - second.start);
}

function recurringOccurrence(event: Event, input: SchedulerInput, boundary: Interval): Interval | null {
  const originalStart = parseIso(event.start, "event.start");
  const originalEnd = parseIso(event.end, "event.end");
  if (originalEnd <= originalStart) return null;

  if (!event.recurrence) {
    return clampInterval({ start: originalStart, end: originalEnd }, boundary);
  }

  const originalLocal = getZonedParts(originalStart, input.timeZone);
  const originalLocalDate = localDateString(originalLocal);
  if (input.localDate < originalLocalDate) return null;

  const recurrenceDays = event.recurrence.daysOfWeek ?? [dayOfWeek(originalLocalDate)];
  if (!recurrenceDays.includes(dayOfWeek(input.localDate))) return null;

  const weeksSinceStart = Math.floor(
    (startOfLocalWeekEpoch(input.localDate) - startOfLocalWeekEpoch(originalLocalDate)) / (7 * DAY_MS),
  );
  if (weeksSinceStart < 0 || weeksSinceStart % event.recurrence.interval !== 0) return null;

  const clock = `${originalLocal.hour.toString().padStart(2, "0")}:${originalLocal.minute.toString().padStart(2, "0")}`;
  const occurrenceStart = zonedDateTime(input.localDate, clock, input.timeZone);
  if (event.recurrence.until && occurrenceStart > parseIso(event.recurrence.until, "recurrence.until")) {
    return null;
  }

  return clampInterval(
    { start: occurrenceStart, end: occurrenceStart + (originalEnd - originalStart) },
    boundary,
  );
}

function eventBusyIntervals(input: SchedulerInput, boundary: Interval): Interval[] {
  const breakMs = Math.max(0, input.rules.minimumBreakMinutes) * 60_000;
  return mergeIntervals(
    input.events.flatMap((event) => {
      const occurrence = recurringOccurrence(event, input, boundary);
      if (!occurrence) return [];
      const buffered = clampInterval(
        { start: occurrence.start - breakMs, end: occurrence.end + breakMs },
        boundary,
      );
      return buffered ? [buffered] : [];
    }),
  );
}

function findPlacement(windows: Interval[], busy: Interval[], durationMinutes: number): Interval | null {
  const durationMs = durationMinutes * 60_000;
  const mergedBusy = mergeIntervals(busy);

  for (const window of windows) {
    let cursor = window.start;
    for (const interval of mergedBusy) {
      if (interval.end <= window.start) continue;
      if (interval.start >= window.end) break;
      if (interval.start > cursor && interval.start - cursor >= durationMs) {
        return { start: cursor, end: cursor + durationMs };
      }
      cursor = Math.max(cursor, interval.end);
      if (cursor >= window.end) break;
    }
    if (window.end - cursor >= durationMs) {
      return { start: cursor, end: cursor + durationMs };
    }
  }
  return null;
}

function schedulingRank(type: SchedulingType): number {
  if (type === "fixed") return 0;
  if (type === "flexible") return 1;
  return 2;
}

function priorityRank(priority: TaskPriority): number {
  if (priority === "high") return 0;
  if (priority === "normal") return 1;
  return 2;
}

function taskDueBucket(task: Task, input: SchedulerInput): number {
  if (!task.due) return 3;
  const dueLocalDate = localDateString(getZonedParts(parseIso(task.due, "task.due"), input.timeZone));
  if (dueLocalDate < input.localDate) return 0;
  if (dueLocalDate === input.localDate) return 1;
  return 2;
}

function taskReason(task: Task, input: SchedulerInput, usedDefaultEstimate: boolean): string {
  const labels: string[] = [];
  if (task.priority === "high") labels.push("High priority");
  if (task.due) {
    const dueDate = localDateString(getZonedParts(parseIso(task.due, "task.due"), input.timeZone));
    if (dueDate < input.localDate) labels.push("Overdue");
    else if (dueDate === input.localDate) labels.push("Due today");
  }
  if (task.schedulingType === "optional") labels.push("Optional");
  if (usedDefaultEstimate) labels.push(`${input.rules.defaultTaskMinutes} min default estimate`);
  return labels.length > 0 ? labels.join(" · ") : "Best available focus window";
}

function routineReason(routine: Routine): string {
  return routine.schedulingType === "optional"
    ? "Optional routine · preferred window"
    : "Routine · preferred window";
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([first], [second]) => first.localeCompare(second))
      .map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

function fingerprint(input: SchedulerInput): string {
  const normalized: SchedulerInput = {
    ...input,
    events: [...input.events].sort((first, second) => first.id.localeCompare(second.id)),
    tasks: [...input.tasks].sort((first, second) => first.id.localeCompare(second.id)),
    routines: [...input.routines].sort((first, second) => first.id.localeCompare(second.id)),
  };
  let hash = 0x811c9dc5;
  for (const character of stableStringify(normalized)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function validateInput(input: SchedulerInput): Interval {
  const rawBoundary = {
    start: parseIso(input.window.start, "window.start"),
    end: parseIso(input.window.end, "window.end"),
  };
  if (rawBoundary.end <= rawBoundary.start) throw new Error("window.end must be after window.start");
  const planningInstant = parseIso(input.planningInstant, "planningInstant");
  const boundary = {
    start:
      planningInstant >= rawBoundary.start && planningInstant < rawBoundary.end
        ? planningInstant
        : rawBoundary.start,
    end: rawBoundary.end,
  };
  parseLocalDate(input.localDate);
  getFormatter(input.timeZone);
  parseClock(input.rules.dayStartsAt, "rules.dayStartsAt");
  parseClock(input.rules.dayEndsAt, "rules.dayEndsAt");
  if (!Number.isFinite(input.rules.minimumBreakMinutes) || input.rules.minimumBreakMinutes < 0) {
    throw new Error("minimumBreakMinutes must be zero or greater");
  }
  if (!Number.isFinite(input.rules.defaultTaskMinutes) || input.rules.defaultTaskMinutes <= 0) {
    throw new Error("defaultTaskMinutes must be greater than zero");
  }
  return boundary;
}

function createPlan(input: SchedulerInput): SchedulePlan {
  const boundary = validateInput(input);
  const baseWindows = workingIntervals(input, boundary);
  const busy = eventBusyIntervals(input, boundary);
  const blocks: ProposedTimeBlock[] = [];
  const unscheduled = new Set<string>();
  const breakMs = input.rules.minimumBreakMinutes * 60_000;
  const localDay = dayOfWeek(input.localDate);

  const addBlock = (
    entityId: string,
    entityType: "task" | "routine",
    placement: Interval,
    reason: string,
  ) => {
    blocks.push({
      id: `plan:${entityType}:${entityId}:${new Date(placement.start).toISOString()}`,
      entityId,
      entityType,
      start: new Date(placement.start).toISOString(),
      end: new Date(placement.end).toISOString(),
      reason,
    });
    busy.push({ start: placement.start, end: Math.min(boundary.end, placement.end + breakMs) });
  };

  const routines = input.routines
    .filter((routine) => routine.active && routine.daysOfWeek.includes(localDay))
    .sort(
      (first, second) =>
        schedulingRank(first.schedulingType) - schedulingRank(second.schedulingType) ||
        first.preferredWindow.start.localeCompare(second.preferredWindow.start) ||
        first.id.localeCompare(second.id),
    );

  for (const routine of routines) {
    const preferred = clampInterval(
      dailyWindow(input.localDate, routine.preferredWindow, input.timeZone),
      boundary,
    );
    const allowed = preferred ? intersectWindows(baseWindows, [preferred]) : [];
    const placement = findPlacement(allowed, busy, routine.estimatedMinutes);
    if (!placement) {
      unscheduled.add(routine.id);
      continue;
    }
    addBlock(routine.id, "routine", placement, routineReason(routine));
  }

  const tasks = input.tasks
    .filter((task) => !task.completed)
    .sort(
      (first, second) =>
        Number(first.schedulingType === "optional") - Number(second.schedulingType === "optional") ||
        taskDueBucket(first, input) - taskDueBucket(second, input) ||
        priorityRank(first.priority) - priorityRank(second.priority) ||
        schedulingRank(first.schedulingType) - schedulingRank(second.schedulingType) ||
        first.id.localeCompare(second.id),
    );

  for (const task of tasks) {
    const usedDefaultEstimate = !task.estimatedMinutes || task.estimatedMinutes <= 0;
    const duration = usedDefaultEstimate ? input.rules.defaultTaskMinutes : task.estimatedMinutes!;
    const placement = findPlacement(baseWindows, busy, duration);
    if (!placement) {
      unscheduled.add(task.id);
      continue;
    }
    addBlock(task.id, "task", placement, taskReason(task, input, usedDefaultEstimate));
  }

  return {
    generatedAt: input.planningInstant,
    inputFingerprint: fingerprint(input),
    blocks: blocks.sort(
      (first, second) => Date.parse(first.start) - Date.parse(second.start) || first.id.localeCompare(second.id),
    ),
    unscheduledEntityIds: [...unscheduled],
  };
}

export const deterministicScheduler: DeterministicScheduler = { createPlan };
