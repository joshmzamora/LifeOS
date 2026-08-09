import type { Event, Routine, Task, TaskPriority } from "@lifeos/core";

export interface SchedulerWindow {
  start: string;
  end: string;
}

export interface SchedulerRules {
  dayStartsAt: string;
  dayEndsAt: string;
  minimumBreakMinutes: number;
  workingWindows: Record<number, SchedulerWindow[]>;
}

export interface SchedulerInput {
  window: SchedulerWindow;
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
};

type SchedulingType = Task["schedulingType"];

type Interval = {
  start: number;
  end: number;
};

interface Candidate {
  key: string;
  entityId: string;
  entityType: "task" | "routine";
  occurrenceDate?: string;
  durationMs: number;
  schedulingType: SchedulingType;
  priorityRank: number;
  latestEnd: number;
  eligibleWindows: Interval[];
  preferredWindows: Interval[];
  reason: string;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;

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

function startOfUtcDay(instant: number): number {
  const date = new Date(instant);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function dateKey(instant: number): string {
  return new Date(instant).toISOString().slice(0, 10);
}

function dayOfWeek(instant: number): number {
  return new Date(instant).getUTCDay();
}

function timeOnUtcDay(dayStart: number, hhmm: string, label: string): number {
  return dayStart + parseMinutes(hhmm, label) * MINUTE_MS;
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

  const windows: Interval[] = [];
  for (let day = startOfUtcDay(bounds.start); day < bounds.end; day += DAY_MS) {
    const weekday = dayOfWeek(day);
    const hasConfiguredWindows = Object.prototype.hasOwnProperty.call(input.rules.workingWindows, weekday);
    const configured = hasConfiguredWindows
      ? input.rules.workingWindows[weekday]
      : [{ start: input.rules.dayStartsAt, end: input.rules.dayEndsAt }];

    for (const window of configured) {
      let start: number;
      let end: number;
      if (TIME_PATTERN.test(window.start) && TIME_PATTERN.test(window.end)) {
        start = timeOnUtcDay(day, window.start, `workingWindows[${weekday}].start`);
        end = timeOnUtcDay(day, window.end, `workingWindows[${weekday}].end`);
        if (end <= start) end += DAY_MS;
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

function mondayOfUtcWeek(dayStart: number): number {
  const weekday = dayOfWeek(dayStart);
  const delta = weekday === 0 ? 6 : weekday - 1;
  return dayStart - delta * DAY_MS;
}

function eventIntervals(event: Event, bounds: Interval): Interval[] {
  const eventStart = parseInstant(event.start, `event ${event.id} start`);
  const eventEnd = parseInstant(event.end, `event ${event.id} end`);
  if (eventEnd <= eventStart) throw new RangeError(`event ${event.id} must end after it starts`);

  if (!event.recurrence) {
    const clamped = clampInterval({ start: eventStart, end: eventEnd }, bounds);
    return clamped ? [clamped] : [];
  }

  const intervalWeeks = Math.max(1, Math.trunc(event.recurrence.interval || 1));
  const weekdays = event.recurrence.daysOfWeek?.length
    ? [...new Set(event.recurrence.daysOfWeek)].sort((a, b) => a - b)
    : [dayOfWeek(eventStart)];
  const until = event.recurrence.until ? parseInstant(event.recurrence.until, `event ${event.id} recurrence until`) : Infinity;
  const duration = eventEnd - eventStart;
  const baseDay = startOfUtcDay(eventStart);
  const baseWeek = mondayOfUtcWeek(baseDay);
  const eventDate = new Date(eventStart);
  const timeOffset =
    eventDate.getUTCHours() * 60 * MINUTE_MS +
    eventDate.getUTCMinutes() * MINUTE_MS +
    eventDate.getUTCSeconds() * 1000 +
    eventDate.getUTCMilliseconds();
  const result: Interval[] = [];

  for (let day = startOfUtcDay(Math.max(bounds.start, baseDay)); day < bounds.end; day += DAY_MS) {
    if (!weekdays.includes(dayOfWeek(day))) continue;
    const weekDelta = Math.floor((mondayOfUtcWeek(day) - baseWeek) / (7 * DAY_MS));
    if (weekDelta < 0 || weekDelta % intervalWeeks !== 0) continue;
    const start = day + timeOffset;
    if (start < eventStart || start > until) continue;
    const clamped = clampInterval({ start, end: start + duration }, bounds);
    if (clamped) result.push(clamped);
  }
  return result;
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

function windowsForDay(windows: Interval[], dayStart: number): Interval[] {
  const day = { start: dayStart, end: dayStart + DAY_MS };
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

    const eligibleWindows = planningWindows
      .map((window) => clampInterval(window, { start: bounds.start, end: due }))
      .filter((window): window is Interval => Boolean(window));
    if (eligibleWindows.length === 0) {
      addUnscheduled(unscheduled, task.id, "task", "no_planning_window", "No configured planning window exists before the task deadline.");
      continue;
    }

    candidates.push({
      key: `task:${task.id}`,
      entityId: task.id,
      entityType: "task",
      durationMs: task.estimatedMinutes * MINUTE_MS,
      schedulingType: task.schedulingType,
      priorityRank: priorityRank(task.priority),
      latestEnd: due,
      eligibleWindows,
      preferredWindows: [],
      reason: task.due
        ? `Scheduled before ${formatIso(due)} using due-date and ${task.priority}-priority ordering.`
        : `Scheduled using ${task.priority}-priority deterministic ordering.`,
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

    for (let day = startOfUtcDay(bounds.start); day < bounds.end; day += DAY_MS) {
      if (!routine.daysOfWeek.includes(dayOfWeek(day))) continue;
      const occurrenceDate = dateKey(day);
      const dayWindows = windowsForDay(planningWindows, day);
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

      let preferredEnd = day + preferredEndMinutes * MINUTE_MS;
      const preferredStart = day + preferredStartMinutes * MINUTE_MS;
      if (preferredEnd <= preferredStart) preferredEnd += DAY_MS;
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

    const occupied = mergeIntervals(input.events.flatMap((event) => eventIntervals(event, bounds)));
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
          candidate.entityType,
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
      blocks.push({
        id: `block-${fingerprint(`${inputFingerprint}:${candidate.key}:${startIso}:${endIso}`)}`,
        entityId: candidate.entityId,
        entityType: candidate.entityType,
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
