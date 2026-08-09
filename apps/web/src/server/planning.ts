import type { LifeOSSnapshot } from "@lifeos/core";
import {
  createSchedulePlan,
  DEFAULT_SCHEDULER_RULES,
  type SchedulePlan,
  type SchedulerInput,
  type SchedulerRules,
  type SchedulerWindow,
} from "@lifeos/scheduler";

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

class PlanningInputError extends Error {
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
  };
}

function parseRequestBody(value: unknown): PlanningRequestBody {
  if (!isRecord(value)) {
    throw new PlanningInputError("invalid_planning_window", "Planning request must be an object.");
  }
  return {
    window: parsePlanningWindow(value.window),
    rules: parseRules(value.rules),
  };
}

export function buildSchedulerInput(
  snapshot: LifeOSSnapshot,
  body: PlanningRequestBody,
): SchedulerInput {
  return {
    window: body.window,
    events: snapshot.events,
    tasks: snapshot.tasks.filter((task) => !task.completed),
    routines: snapshot.routines.filter((routine) => routine.active),
    rules: {
      ...DEFAULT_SCHEDULER_RULES,
      ...body.rules,
      workingWindows: body.rules?.workingWindows ?? DEFAULT_SCHEDULER_RULES.workingWindows,
    },
  };
}

export function createWorkspaceSchedulePlan(
  snapshot: LifeOSSnapshot,
  body: PlanningRequestBody,
): SchedulePlan {
  return createSchedulePlan(buildSchedulerInput(snapshot, body));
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
    body = parseRequestBody(rawBody);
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
