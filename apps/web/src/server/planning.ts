import { eventBlocksTime, type Event, type LifeOSSnapshot, type PlannedTiming, type Routine } from "@lifeos/core";
import {
  createSchedulePlan,
  DEFAULT_SCHEDULER_RULES,
  type SchedulePlan,
  type SchedulerInput,
  type SchedulerRules,
  type SchedulerWindow,
} from "@lifeos/scheduler";
import { shouldScheduleAdaptiveRoutineInWindow } from "./adaptive-routine-planning";
import { paceTasksForPlanning } from "./deadline-pacing";
import { transitionReservations } from "./transition-reservations";

type PlanningErrorCode =
  | "invalid_planning_window"
  | "invalid_scheduler_rules"
  | "invalid_scheduler_input";

export interface PlanningRequestBody {
  window: SchedulerWindow;
  rules?: Partial<SchedulerRules> & {
    workingWindows?: Record<number, SchedulerWindow[]>;
  };
}

export type SnapshotLoader = () => LifeOSSnapshot | Promise<LifeOSSnapshot>;

interface PlanningOptions {
  paceTasks?: boolean;
  scheduleRoutines?: boolean;
}

export class PlanningInputError extends Error {
  constructor(
    readonly code: PlanningErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PlanningInputError";
  }
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parsePlanningWindow(value: unknown): SchedulerWindow {
  if (!isRecord(value) || typeof value.start !== "string" || typeof value.end !== "string") {
    throw new PlanningInputError(
      "invalid_planning_window",
      "Planning window must include start and end ISO date-times.",
    );
  }

  const start = Date.parse(value.start);
  const end = Date.parse(value.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new PlanningInputError(
      "invalid_planning_window",
      "Planning window start and end must be valid ISO date-times.",
    );
  }
  if (end <= start) {
    throw new PlanningInputError(
      "invalid_planning_window",
      "Planning window must end after it starts.",
    );
  }

  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
  };
}

function parseWorkingWindows(value: unknown): Record<number, SchedulerWindow[]> {
  if (!isRecord(value)) {
    throw new PlanningInputError(
      "invalid_scheduler_rules",
      "workingWindows must be an object keyed by weekday.",
    );
  }

  const result: Record<number, SchedulerWindow[]> = {};
  for (const [weekdayKey, windows] of Object.entries(value)) {
    const weekday = Number(weekdayKey);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6 || !Array.isArray(windows)) {
      throw new PlanningInputError(
        "invalid_scheduler_rules",
        "workingWindows keys must be weekdays 0 through 6 with arrays of windows.",
      );
    }

    result[weekday] = windows.map((window) => {
      if (!isRecord(window) || typeof window.start !== "string" || typeof window.end !== "string") {
        throw new PlanningInputError(
          "invalid_scheduler_rules",
          `workingWindows[${weekday}] entries must include string start and end values.`,
        );
      }
      return { start: window.start, end: window.end };
    });
  }

  return result;
}

function parseTimeZone(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new PlanningInputError(
      "invalid_scheduler_rules",
      "timeZone must be a valid IANA time zone.",
    );
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
  } catch {
    throw new PlanningInputError(
      "invalid_scheduler_rules",
      "timeZone must be a valid IANA time zone.",
    );
  }
  return value;
}

function parseRules(value: unknown): SchedulerRules {
  if (value === undefined) {
    return {
      ...DEFAULT_SCHEDULER_RULES,
      workingWindows: { ...DEFAULT_SCHEDULER_RULES.workingWindows },
    };
  }
  if (!isRecord(value)) {
    throw new PlanningInputError("invalid_scheduler_rules", "Scheduler rules must be an object.");
  }

  const dayStartsAt = value.dayStartsAt ?? DEFAULT_SCHEDULER_RULES.dayStartsAt;
  const dayEndsAt = value.dayEndsAt ?? DEFAULT_SCHEDULER_RULES.dayEndsAt;
  const minimumBreakMinutes =
    value.minimumBreakMinutes ?? DEFAULT_SCHEDULER_RULES.minimumBreakMinutes;
  const workingWindows =
    value.workingWindows === undefined
      ? { ...DEFAULT_SCHEDULER_RULES.workingWindows }
      : parseWorkingWindows(value.workingWindows);
  const timeZone = parseTimeZone(value.timeZone ?? DEFAULT_SCHEDULER_RULES.timeZone);

  if (typeof dayStartsAt !== "string" || typeof dayEndsAt !== "string") {
    throw new PlanningInputError(
      "invalid_scheduler_rules",
      "dayStartsAt and dayEndsAt must be HH:mm strings.",
    );
  }
  if (
    typeof minimumBreakMinutes !== "number" ||
    !Number.isFinite(minimumBreakMinutes) ||
    minimumBreakMinutes < 0
  ) {
    throw new PlanningInputError(
      "invalid_scheduler_rules",
      "minimumBreakMinutes must be a non-negative number.",
    );
  }

  return {
    dayStartsAt,
    dayEndsAt,
    minimumBreakMinutes,
    workingWindows,
    timeZone,
  };
}

export function parsePlanningRequestBody(value: unknown): PlanningRequestBody {
  if (!isRecord(value)) {
    throw new PlanningInputError("invalid_planning_window", "Planning request must be an object.");
  }
  return {
    window: parsePlanningWindow(value.window),
    rules: parseRules(value.rules),
  };
}

function timingOverlapsWindow(timing: PlannedTiming, window: SchedulerWindow): boolean {
  const start = Date.parse(timing.start);
  const end = Date.parse(timing.end);
  const windowStart = Date.parse(window.start);
  const windowEnd = Date.parse(window.end);
  return Number.isFinite(start) && Number.isFinite(end) && start < windowEnd && end > windowStart;
}

function committedRoutineTimings(snapshot: LifeOSSnapshot, window: SchedulerWindow): Array<{
  entity: Routine;
  timing: PlannedTiming;
}> {
  const result: Array<{
    entity: Routine;
    timing: PlannedTiming;
  }> = [];

  for (const routine of snapshot.routines) {
    for (const timing of routine.planned ?? []) {
      if (timingOverlapsWindow(timing, window)) result.push({ entity: routine, timing });
    }
  }
  return result;
}

function committedAsEvents(snapshot: LifeOSSnapshot, window: SchedulerWindow): Event[] {
  return committedRoutineTimings(snapshot, window).map(({ entity, timing }) => ({
    id: `planned:routine:${entity.id}:${timing.blockId}`,
    title: entity.title,
    start: timing.start,
    end: timing.end,
    category: "Committed plan",
    schedulingType: "fixed",
    createdAt: timing.appliedAt,
    updatedAt: timing.appliedAt,
    source: { kind: "manual", provider: "lifeos-plan" },
  }));
}

function weekdayInTimeZone(instant: string, timeZone: string): number {
  const value = Date.parse(instant);
  if (!Number.isFinite(value)) return new Date(instant).getUTCDay();
  const parts: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value))) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)),
  ).getUTCDay();
}

function routineForWindow(
  routine: Routine,
  window: SchedulerWindow,
  timeZone: string,
): Routine | null {
  const plannedWeekdays = new Set(
    (routine.planned ?? [])
      .filter((timing) => timingOverlapsWindow(timing, window))
      .map((timing) => weekdayInTimeZone(timing.start, timeZone)),
  );
  const daysOfWeek = routine.daysOfWeek.filter((weekday) => !plannedWeekdays.has(weekday));
  if (daysOfWeek.length === 0) return null;

  if (routine.adaptive) {
    if (!shouldScheduleAdaptiveRoutineInWindow(routine, window, timeZone)) return null;
    const currentWeekday = weekdayInTimeZone(window.start, timeZone);
    return daysOfWeek.includes(currentWeekday)
      ? { ...routine, daysOfWeek: [currentWeekday] }
      : null;
  }

  return { ...routine, daysOfWeek };
}

export function buildSchedulerInput(
  snapshot: LifeOSSnapshot,
  body: PlanningRequestBody,
  options: PlanningOptions = {},
): SchedulerInput {
  const rules: SchedulerRules = {
    ...DEFAULT_SCHEDULER_RULES,
    ...body.rules,
    workingWindows: body.rules?.workingWindows ?? DEFAULT_SCHEDULER_RULES.workingWindows,
  };
  const transitionEvents = transitionReservations(
    snapshot.events,
    body.window,
    rules.timeZone,
  );

  return {
    window: body.window,
    events: [
      ...snapshot.events.filter(eventBlocksTime),
      ...committedAsEvents(snapshot, body.window),
      ...transitionEvents,
    ],
    tasks: options.paceTasks === false ? snapshot.tasks : paceTasksForPlanning(snapshot, body.window, rules.timeZone),
    routines: options.scheduleRoutines === false ? [] : snapshot.routines
      .filter((routine) => routine.active)
      .map((routine) => routineForWindow(routine, body.window, rules.timeZone))
      .filter((routine): routine is Routine => Boolean(routine)),
    workSessions: snapshot.workSessions,
    rules,
  };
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

export function createWorkspaceSchedulePlan(
  snapshot: LifeOSSnapshot,
  body: PlanningRequestBody,
  options: PlanningOptions = {},
): SchedulePlan {
  const plan = createSchedulePlan(buildSchedulerInput(snapshot, body, options));
  return {
    ...plan,
    inputFingerprint: fingerprint({
      snapshot,
      planning: { window: body.window, rules: body.rules },
      ...(Object.keys(options).length ? { options } : {}),
    }),
  };
}

export async function handlePlanningRequest(
  request: Request,
  loadSnapshot: SnapshotLoader,
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { allow: "POST", "cache-control": "no-store" } });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return json(
      { code: "invalid_planning_window", error: "Planning request must contain valid JSON." },
      400,
    );
  }

  let body: PlanningRequestBody;
  try {
    body = parsePlanningRequestBody(rawBody);
  } catch (error) {
    if (error instanceof PlanningInputError) {
      return json({ code: error.code, error: error.message }, 400);
    }
    throw error;
  }

  const snapshot = await loadSnapshot();
  try {
    return json(createWorkspaceSchedulePlan(snapshot, body));
  } catch (error) {
    if (error instanceof RangeError) {
      return json({ code: "invalid_scheduler_input", error: error.message }, 400);
    }
    throw error;
  }
}
