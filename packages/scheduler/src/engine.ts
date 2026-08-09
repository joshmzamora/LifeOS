import type {
  Constraint,
  EntityRelationship,
  EntityType,
  Event,
  ExecutionRecord,
  Goal,
  Habit,
  Plan,
  PlannedBlock,
  PlanningPreferences,
  Project,
  Routine,
  StrategicPriority,
  Task,
} from "@lifeos/core";
import { fingerprintSchedulerInput } from "./fingerprint";
import {
  addCalendarDays,
  calendarDayDistance,
  clipInterval,
  clockAt,
  contains,
  dateKeyAt,
  dayOfWeek,
  intersectIntervalSets,
  intervalForLocalWindow,
  isClock,
  localDateTimeToInstant,
  localDatesForWindow,
  mergeIntervals,
  overlaps,
  parseInstant,
  roundDurationMinutes,
  roundUp,
  subtractIntervals,
  type Interval,
} from "./time";
import {
  DEFAULT_SCHEDULER_RULES,
  type DeterministicScheduler,
  type NormalizedSchedulerInput,
  type SchedulePlan,
  type SchedulerDiagnostic,
  type SchedulerInput,
  type SchedulerRules,
  type SchedulerWindow,
  type UnscheduledItem,
  type UnscheduledReasonCode,
} from "./types";

const MINUTE = 60_000;
const DAY = 86_400_000;
const SUPPORTED_HARD_CONSTRAINTS = new Set<Constraint["kind"]>([
  "availability",
  "blocked_time",
  "work_window",
  "max_daily_load",
  "minimum_break",
  "preferred_window",
]);

interface WorkItem {
  key: string;
  entityType: "task" | "routine";
  entityId: string;
  occurrenceKey?: string;
  schedulingType: "fixed" | "flexible" | "optional";
  durationMinutes: number;
  due?: number;
  overdue: boolean;
  preferredInterval?: Interval;
  localDate?: string;
  contextKeys: Set<string>;
  strategicWeight: number;
  habitPressure: number;
  urgency: number;
  effectivePriority: number;
  rankIndex: number;
  task?: Task;
  routine?: Routine;
}

interface FixedInterval extends Interval {
  entityId: string;
}

interface Placement extends Interval {
  item: WorkItem;
  score: number;
  reason: string;
  locked?: boolean;
}

interface Candidate extends Interval {
  score: number;
  reason: string;
  sourceInterval: Interval;
}

interface CandidateResult {
  candidates: Candidate[];
  rejects: Set<UnscheduledReasonCode>;
  blockingConstraintIds: Set<string>;
}

interface SchedulerState {
  input: NormalizedSchedulerInput;
  horizon: Interval;
  dates: string[];
  baseWorkIntervals: Interval[];
  fixedIntervals: FixedInterval[];
  globalMinimumBreakMinutes: number;
  globalMaxDailyLoadMinutes?: number;
  previousByKey: Map<string, PlannedBlock>;
  adjacency: Map<string, Set<string>>;
  contextByItemKey: Map<string, Set<string>>;
}

function iso(instant: number): string {
  return new Date(instant).toISOString();
}

function sortById<T extends { id: string }>(values: T[] | undefined): T[] {
  return [...(values ?? [])].sort((a, b) => a.id.localeCompare(b.id));
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

export function normalizeSchedulerInput(input: SchedulerInput): NormalizedSchedulerInput {
  const start = parseInstant(input.window.start);
  const end = parseInstant(input.window.end);
  const asOf = parseInstant(input.asOf);
  if (start === null || end === null || end <= start) throw new RangeError("Scheduler window is invalid");
  if (asOf === null) throw new RangeError("Scheduler asOf is invalid");

  const timezone = input.planningPreferences?.timezone ?? input.timezone ?? "UTC";
  new Intl.DateTimeFormat("en", { timeZone: timezone }).format(new Date(asOf));

  const suppliedRules = input.rules ?? {};
  const provisionalRules: SchedulerRules = {
    ...DEFAULT_SCHEDULER_RULES,
    ...suppliedRules,
    workingWindows: suppliedRules.workingWindows ?? DEFAULT_SCHEDULER_RULES.workingWindows,
    timeQuantumMinutes: positiveInteger(
      suppliedRules.timeQuantumMinutes,
      DEFAULT_SCHEDULER_RULES.timeQuantumMinutes,
    ),
    maxPlanningDays: positiveInteger(suppliedRules.maxPlanningDays, DEFAULT_SCHEDULER_RULES.maxPlanningDays),
    maxRepairDepth: Math.max(0, Math.floor(suppliedRules.maxRepairDepth ?? DEFAULT_SCHEDULER_RULES.maxRepairDepth)),
    maxDisplacedBlocks: positiveInteger(
      suppliedRules.maxDisplacedBlocks,
      DEFAULT_SCHEDULER_RULES.maxDisplacedBlocks,
    ),
    maxRepairCandidates: positiveInteger(
      suppliedRules.maxRepairCandidates,
      DEFAULT_SCHEDULER_RULES.maxRepairCandidates,
    ),
  };

  const planningPreferences: PlanningPreferences = input.planningPreferences ?? {
    timezone,
    dayStartsAt: provisionalRules.dayStartsAt,
    dayEndsAt: provisionalRules.dayEndsAt,
    defaultMinimumBreakMinutes: provisionalRules.minimumBreakMinutes,
  };

  const rules: SchedulerRules = {
    ...provisionalRules,
    dayStartsAt: suppliedRules.dayStartsAt ?? planningPreferences.dayStartsAt,
    dayEndsAt: suppliedRules.dayEndsAt ?? planningPreferences.dayEndsAt,
    minimumBreakMinutes: Math.max(
      0,
      Math.floor(
        suppliedRules.minimumBreakMinutes ?? planningPreferences.defaultMinimumBreakMinutes,
      ),
    ),
  };

  const localDates = localDatesForWindow(start, end, timezone);
  if (localDates.length > rules.maxPlanningDays) {
    throw new RangeError(`Planning horizon exceeds ${rules.maxPlanningDays} local days`);
  }

  return {
    window: { start: iso(start), end: iso(end) },
    asOf: iso(asOf),
    schedulerVersion: input.schedulerVersion ?? "lifeos-scheduler-v1",
    timezone,
    events: sortById(input.events),
    tasks: sortById(input.tasks),
    routines: sortById(input.routines),
    goals: sortById(input.goals),
    projects: sortById(input.projects),
    courses: sortById(input.courses),
    habits: sortById(input.habits),
    healthMetrics: sortById(input.healthMetrics),
    constraints: sortById(input.constraints).filter((constraint) => constraint.enabled),
    relationships: sortById(input.relationships),
    planningPreferences: { ...planningPreferences, timezone },
    executionHistory: sortById(input.executionHistory),
    previousActivePlan: input.previousActivePlan,
    rules,
  };
}

function refKey(entityType: EntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

function buildAdjacency(relationships: EntityRelationship[]): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  const add = (from: string, to: string) => {
    const set = adjacency.get(from) ?? new Set<string>();
    set.add(to);
    adjacency.set(from, set);
  };
  for (const relationship of relationships) {
    const from = refKey(relationship.from.entityType, relationship.from.entityId);
    const to = refKey(relationship.to.entityType, relationship.to.entityId);
    add(from, to);
    add(to, from);
  }
  return adjacency;
}

function reachableContextKeys(
  entityType: "task" | "routine",
  entityId: string,
  adjacency: Map<string, Set<string>>,
): Set<string> {
  const start = refKey(entityType, entityId);
  const visited = new Set<string>([start]);
  let frontier = [start];
  const context = new Set<string>();
  for (let depth = 0; depth < 2; depth += 1) {
    const next: string[] = [];
    for (const key of frontier.sort()) {
      for (const neighbor of [...(adjacency.get(key) ?? [])].sort()) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        next.push(neighbor);
        if (/^(goal|project|course|habit):/.test(neighbor)) context.add(neighbor);
      }
    }
    frontier = next;
  }
  return context;
}

function strategicValue(priority: StrategicPriority): number {
  if (priority === "critical") return 45;
  if (priority === "high") return 25;
  if (priority === "normal") return 10;
  return 0;
}

function strategicWeight(
  context: Set<string>,
  goals: Map<string, Goal>,
  projects: Map<string, Project>,
): number {
  let weight = 0;
  for (const key of context) {
    const [type, id] = key.split(":", 2) as [string, string];
    if (type === "goal") {
      const goal = goals.get(id);
      if (goal?.status === "active") weight = Math.max(weight, strategicValue(goal.priority));
    }
    if (type === "project") {
      const project = projects.get(id);
      if (project && (project.status === "active" || project.status === "blocked")) {
        weight = Math.max(weight, strategicValue(project.priority));
      }
    }
  }
  return weight;
}

function ruleMinutes(constraint: Constraint): number | null {
  const value = constraint.rule.minutes;
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function ruleWindowObjects(rule: Record<string, unknown>): Record<string, unknown>[] | null {
  if (Array.isArray(rule.windows)) {
    const windows = rule.windows.filter(
      (window): window is Record<string, unknown> => Boolean(window) && typeof window === "object",
    );
    return windows.length === rule.windows.length ? windows : null;
  }
  return [rule];
}

function windowsFromConstraint(
  constraint: Constraint,
  dates: string[],
  timezone: string,
  horizon: Interval,
): Interval[] | null {
  const windows = ruleWindowObjects(constraint.rule);
  if (!windows) return null;
  const result: Interval[] = [];
  for (const window of windows) {
    const start = window.start;
    const end = window.end;
    if (typeof start !== "string" || typeof end !== "string") return null;
    const specifiedDays = Array.isArray(window.daysOfWeek)
      ? window.daysOfWeek.filter((day): day is number => typeof day === "number")
      : null;
    const specifiedDate = typeof window.date === "string" ? window.date : null;

    if (isClock(start) && isClock(end)) {
      for (const date of dates) {
        if (specifiedDate && specifiedDate !== date) continue;
        if (specifiedDays && !specifiedDays.includes(dayOfWeek(date))) continue;
        const interval = intervalForLocalWindow(date, { start, end }, timezone);
        if (!interval) return null;
        const clipped = clipInterval(interval, horizon);
        if (clipped) result.push(clipped);
      }
      continue;
    }

    const absoluteStart = parseInstant(start);
    const absoluteEnd = parseInstant(end);
    if (absoluteStart === null || absoluteEnd === null || absoluteEnd <= absoluteStart) return null;
    const clipped = clipInterval({ start: absoluteStart, end: absoluteEnd }, horizon);
    if (clipped) result.push(clipped);
  }
  return mergeIntervals(result);
}

function constraintApplies(constraint: Constraint, item: WorkItem): boolean {
  const scope = constraint.scope;
  if (!scope) return true;
  let hasSupportedScope = false;
  if (scope.entityIds?.length) {
    hasSupportedScope = true;
    if (!scope.entityIds.includes(item.entityId)) return false;
  }
  if (scope.entityTypes?.length) {
    hasSupportedScope = true;
    if (!scope.entityTypes.includes(item.entityType)) return false;
  }
  if (scope.categories?.length && !hasSupportedScope) return false;
  return true;
}

function isGlobalConstraint(constraint: Constraint): boolean {
  return !constraint.scope ||
    (!constraint.scope.entityIds?.length &&
      !constraint.scope.entityTypes?.length &&
      !constraint.scope.categories?.length);
}

function baseWorkingIntervals(input: NormalizedSchedulerInput, dates: string[], horizon: Interval): Interval[] {
  const result: Interval[] = [];
  for (const date of dates) {
    const weekday = dayOfWeek(date);
    const hasOverride = Object.prototype.hasOwnProperty.call(input.rules.workingWindows, weekday);
    const windows: SchedulerWindow[] = hasOverride
      ? input.rules.workingWindows[weekday] ?? []
      : [{ start: input.rules.dayStartsAt, end: input.rules.dayEndsAt }];
    for (const window of windows) {
      const interval = intervalForLocalWindow(date, window, input.timezone);
      if (!interval) continue;
      const clipped = clipInterval(interval, horizon);
      if (clipped) result.push(clipped);
    }
  }
  return mergeIntervals(result);
}

function expandEvent(event: Event, input: NormalizedSchedulerInput, dates: string[], horizon: Interval): FixedInterval[] {
  const start = parseInstant(event.start);
  const end = parseInstant(event.end);
  if (start === null || end === null || end <= start) return [];
  if (!event.recurrence) {
    const clipped = clipInterval({ start, end }, horizon);
    return clipped ? [{ ...clipped, entityId: event.id }] : [];
  }

  const baseDate = dateKeyAt(start, input.timezone);
  const startClock = clockAt(start, input.timezone);
  const duration = end - start;
  const originalDay = dayOfWeek(baseDate);
  const allowedDays = event.recurrence.daysOfWeek?.length
    ? event.recurrence.daysOfWeek
    : [originalDay];
  const intervalWeeks = Math.max(1, event.recurrence.interval || 1);
  const until = event.recurrence.until ? parseInstant(event.recurrence.until) : null;
  const result: FixedInterval[] = [];

  for (const date of dates) {
    const dayDistance = calendarDayDistance(baseDate, date);
    if (dayDistance < 0 || !allowedDays.includes(dayOfWeek(date))) continue;
    if (Math.floor(dayDistance / 7) % intervalWeeks !== 0) continue;
    const occurrenceStart = localDateTimeToInstant(date, startClock, input.timezone);
    if (until !== null && occurrenceStart > until) continue;
    const clipped = clipInterval(
      { start: occurrenceStart, end: occurrenceStart + duration },
      horizon,
    );
    if (clipped) result.push({ ...clipped, entityId: event.id });
  }
  return result;
}

function buildFixedIntervals(
  input: NormalizedSchedulerInput,
  dates: string[],
  horizon: Interval,
): { intervals: FixedInterval[]; diagnostics: SchedulerDiagnostic[] } {
  const diagnostics: SchedulerDiagnostic[] = [];
  const intervals: FixedInterval[] = [];
  for (const event of input.events) {
    const expanded = expandEvent(event, input, dates, horizon);
    if (expanded.length === 0 && (parseInstant(event.start) === null || parseInstant(event.end) === null)) {
      diagnostics.push({
        code: "invalid_fixed_event",
        message: `Fixed event ${event.id} has invalid timing.`,
        entityIds: [event.id],
      });
    }
    intervals.push(...expanded);
  }
  intervals.sort((a, b) => a.start - b.start || a.end - b.end || a.entityId.localeCompare(b.entityId));
  for (let i = 0; i < intervals.length; i += 1) {
    for (let j = i + 1; j < intervals.length && intervals[j]!.start < intervals[i]!.end; j += 1) {
      if (overlaps(intervals[i]!, intervals[j]!)) {
        diagnostics.push({
          code: "fixed_commitment_conflict",
          message: `Fixed commitments ${intervals[i]!.entityId} and ${intervals[j]!.entityId} overlap.`,
          entityIds: [intervals[i]!.entityId, intervals[j]!.entityId].sort(),
        });
      }
    }
  }
  return { intervals, diagnostics };
}

function applyGlobalHardConstraints(
  input: NormalizedSchedulerInput,
  dates: string[],
  horizon: Interval,
  initial: Interval[],
): {
  intervals: Interval[];
  minimumBreakMinutes: number;
  maxDailyLoadMinutes?: number;
} {
  let intervals = initial;
  let minimumBreakMinutes = input.rules.minimumBreakMinutes;
  let maxDailyLoadMinutes: number | undefined;
  for (const constraint of input.constraints) {
    if (constraint.strength !== "hard" || !isGlobalConstraint(constraint)) continue;
    if (constraint.kind === "minimum_break") {
      const minutes = ruleMinutes(constraint);
      if (minutes !== null) minimumBreakMinutes = Math.max(minimumBreakMinutes, minutes);
      continue;
    }
    if (constraint.kind === "max_daily_load") {
      const minutes = ruleMinutes(constraint);
      if (minutes !== null) {
        maxDailyLoadMinutes = maxDailyLoadMinutes === undefined
          ? minutes
          : Math.min(maxDailyLoadMinutes, minutes);
      }
      continue;
    }
    if (constraint.kind === "availability" || constraint.kind === "work_window") {
      const windows = windowsFromConstraint(constraint, dates, input.timezone, horizon);
      if (windows) intervals = intersectIntervalSets(intervals, windows);
      continue;
    }
    if (constraint.kind === "blocked_time") {
      const windows = windowsFromConstraint(constraint, dates, input.timezone, horizon);
      if (windows) intervals = subtractIntervals(intervals, windows);
    }
  }
  return { intervals, minimumBreakMinutes, maxDailyLoadMinutes };
}

function historicalDuration(task: Task, executions: ExecutionRecord[], quantum: number): number | null {
  const completed = executions
    .filter(
      (execution) =>
        execution.entityType === "task" &&
        execution.entityId === task.id &&
        execution.status === "completed" &&
        typeof execution.actualMinutes === "number" &&
        execution.actualMinutes > 0,
    )
    .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))
    .slice(0, 5)
    .map((execution) => execution.actualMinutes!);
  if (completed.length < 3) return null;
  const sorted = [...completed].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  return roundDurationMinutes(Math.min(240, Math.max(10, median)), quantum);
}

function latestPartialMinutes(
  entityType: "task" | "routine",
  entityId: string,
  executions: ExecutionRecord[],
  occurrenceKey?: string,
): number {
  const partial = executions
    .filter(
      (execution) =>
        execution.entityType === entityType &&
        execution.entityId === entityId &&
        execution.status === "partial" &&
        (occurrenceKey ? execution.occurrenceKey === occurrenceKey : true) &&
        typeof execution.actualMinutes === "number" &&
        execution.actualMinutes > 0,
    )
    .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))[0];
  return partial?.actualMinutes ?? 0;
}

function resolveTaskDuration(
  task: Task,
  input: NormalizedSchedulerInput,
): { minutes?: number; error?: UnscheduledReasonCode } {
  let duration: number | null = null;
  if (task.estimatedMinutes !== undefined) {
    if (!Number.isFinite(task.estimatedMinutes) || task.estimatedMinutes <= 0) {
      return { error: "invalid_duration" };
    }
    duration = roundDurationMinutes(task.estimatedMinutes, input.rules.timeQuantumMinutes);
  } else {
    duration = historicalDuration(task, input.executionHistory, input.rules.timeQuantumMinutes);
    if (duration === null && input.rules.durationFallbackMinutes !== undefined) {
      if (!Number.isFinite(input.rules.durationFallbackMinutes) || input.rules.durationFallbackMinutes <= 0) {
        return { error: "invalid_duration" };
      }
      duration = roundDurationMinutes(
        input.rules.durationFallbackMinutes,
        input.rules.timeQuantumMinutes,
      );
    }
  }
  if (duration === null) return { error: "missing_duration" };
  const partial = latestPartialMinutes("task", task.id, input.executionHistory);
  return { minutes: Math.max(input.rules.timeQuantumMinutes, duration - partial) };
}

function taskCompletedByExecution(task: Task, executions: ExecutionRecord[]): boolean {
  return executions.some(
    (execution) =>
      execution.entityType === "task" &&
      execution.entityId === task.id &&
      execution.status === "completed",
  );
}

function priorityBase(task?: Task, schedulingType?: WorkItem["schedulingType"]): number {
  let value = task?.priority === "high" ? 60 : task?.priority === "low" ? 10 : 30;
  if (schedulingType === "optional") value -= 20;
  return value;
}

function urgencyFor(due: number | undefined, asOf: number): number {
  if (due === undefined) return 0;
  if (due <= asOf) return 1000;
  const remainingHours = (due - asOf) / 3_600_000;
  if (remainingHours <= 24) return 400;
  if (remainingHours <= 48) return 250;
  if (remainingHours <= 24 * 7) return 100;
  return 0;
}

function periodKey(date: string, period: "day" | "week"): string {
  if (period === "day") return date;
  const weekday = dayOfWeek(date);
  const mondayOffset = (weekday + 6) % 7;
  return addCalendarDays(date, -mondayOffset);
}

function executionLocalDate(execution: ExecutionRecord, timezone: string): string | null {
  if (execution.occurrenceKey) {
    const match = execution.occurrenceKey.match(/:(\d{4}-\d{2}-\d{2})$/);
    if (match) return match[1]!;
  }
  const instant = parseInstant(execution.startedAt ?? execution.recordedAt);
  return instant === null ? null : dateKeyAt(instant, timezone);
}

function applyHabitPressure(items: WorkItem[], input: NormalizedSchedulerInput): void {
  const activeHabits = new Map(
    input.habits.filter((habit) => habit.status === "active").map((habit) => [habit.id, habit]),
  );
  if (activeHabits.size === 0) return;

  const routineHabits = new Map<string, Set<string>>();
  for (const relationship of input.relationships) {
    const pairs = [
      [relationship.from, relationship.to],
      [relationship.to, relationship.from],
    ] as const;
    for (const [routineRef, habitRef] of pairs) {
      if (routineRef.entityType !== "routine" || habitRef.entityType !== "habit") continue;
      if (!activeHabits.has(habitRef.entityId)) continue;
      const set = routineHabits.get(routineRef.entityId) ?? new Set<string>();
      set.add(habitRef.entityId);
      routineHabits.set(routineRef.entityId, set);
    }
  }

  const linkedRoutinesByHabit = new Map<string, Set<string>>();
  for (const [routineId, habitIds] of routineHabits) {
    for (const habitId of habitIds) {
      const set = linkedRoutinesByHabit.get(habitId) ?? new Set<string>();
      set.add(routineId);
      linkedRoutinesByHabit.set(habitId, set);
    }
  }

  for (const item of items.filter((value) => value.entityType === "routine" && value.localDate)) {
    let pressure = 0;
    for (const habitId of routineHabits.get(item.entityId) ?? []) {
      const habit = activeHabits.get(habitId)!;
      const itemPeriod = periodKey(item.localDate!, habit.cadence.period);
      const linkedRoutines = linkedRoutinesByHabit.get(habitId) ?? new Set<string>();
      const completed = input.executionHistory.filter((execution) => {
        if (execution.entityType !== "routine" || execution.status !== "completed") return false;
        if (!linkedRoutines.has(execution.entityId)) return false;
        const date = executionLocalDate(execution, input.timezone);
        return date !== null && periodKey(date, habit.cadence.period) === itemPeriod;
      }).length;
      const deficit = Math.max(0, habit.cadence.targetCount - completed);
      if (deficit === 0) continue;
      const remaining = items.filter(
        (candidate) =>
          candidate.entityType === "routine" &&
          candidate.localDate !== undefined &&
          linkedRoutines.has(candidate.entityId) &&
          periodKey(candidate.localDate, habit.cadence.period) === itemPeriod,
      ).length;
      pressure = Math.max(
        pressure,
        remaining <= deficit ? 200 : remaining <= deficit + 1 ? 100 : 30,
      );
    }
    item.habitPressure = pressure;
  }
}

function unsupportedHardConstraintIds(item: WorkItem, input: NormalizedSchedulerInput): string[] {
  return input.constraints
    .filter(
      (constraint) =>
        constraint.strength === "hard" &&
        constraintApplies(constraint, item) &&
        !SUPPORTED_HARD_CONSTRAINTS.has(constraint.kind),
    )
    .map((constraint) => constraint.id)
    .sort();
}

function buildWorkItems(
  input: NormalizedSchedulerInput,
  state: Pick<SchedulerState, "dates" | "adjacency" | "horizon">,
): { items: WorkItem[]; unscheduled: UnscheduledItem[] } {
  const items: WorkItem[] = [];
  const unscheduled: UnscheduledItem[] = [];
  const goals = new Map(input.goals.map((goal) => [goal.id, goal]));
  const projects = new Map(input.projects.map((project) => [project.id, project]));
  const asOf = parseInstant(input.asOf)!;

  for (const task of input.tasks) {
    if (task.completed || taskCompletedByExecution(task, input.executionHistory)) continue;
    if (task.schedulingType === "fixed") {
      unscheduled.push(reasonFor("task", task.id, "fixed_task_missing_time"));
      continue;
    }
    const resolved = resolveTaskDuration(task, input);
    if (resolved.error) {
      unscheduled.push(reasonFor("task", task.id, resolved.error));
      continue;
    }
    const due = task.due ? parseInstant(task.due) : undefined;
    if (task.due && due === null) {
      unscheduled.push(reasonFor("task", task.id, "invalid_time_window"));
      continue;
    }
    const context = reachableContextKeys("task", task.id, state.adjacency);
    const item: WorkItem = {
      key: `task:${task.id}`,
      entityType: "task",
      entityId: task.id,
      schedulingType: task.schedulingType,
      durationMinutes: resolved.minutes!,
      due: due ?? undefined,
      overdue: due !== null && due !== undefined && due <= asOf,
      contextKeys: context,
      strategicWeight: strategicWeight(context, goals, projects),
      habitPressure: 0,
      urgency: urgencyFor(due ?? undefined, asOf),
      effectivePriority: 0,
      rankIndex: Number.MAX_SAFE_INTEGER,
      task,
    };
    const unsupported = unsupportedHardConstraintIds(item, input);
    if (unsupported.length) {
      unscheduled.push(reasonFor("task", task.id, "unsupported_hard_constraint", undefined, unsupported));
      continue;
    }
    items.push(item);
  }

  for (const routine of input.routines) {
    if (!routine.active) continue;
    if (!isClock(routine.preferredWindow.start) || !isClock(routine.preferredWindow.end)) {
      unscheduled.push(reasonFor("routine", routine.id, "invalid_time_window"));
      continue;
    }
    if (!Number.isFinite(routine.estimatedMinutes) || routine.estimatedMinutes <= 0) {
      unscheduled.push(reasonFor("routine", routine.id, "invalid_duration"));
      continue;
    }
    const baseDuration = roundDurationMinutes(
      routine.estimatedMinutes,
      input.rules.timeQuantumMinutes,
    );
    for (const date of state.dates) {
      if (!routine.daysOfWeek.includes(dayOfWeek(date))) continue;
      const occurrenceKey = `routine:${routine.id}:${date}`;
      const execution = input.executionHistory
        .filter(
          (record) =>
            record.entityType === "routine" &&
            record.entityId === routine.id &&
            record.occurrenceKey === occurrenceKey,
        )
        .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))[0];
      if (execution?.status === "completed") continue;
      if (execution?.status === "skipped") {
        unscheduled.push(
          reasonFor("routine", routine.id, "routine_occurrence_skipped", occurrenceKey),
        );
        continue;
      }
      const preferred = intervalForLocalWindow(date, routine.preferredWindow, input.timezone);
      if (!preferred) {
        unscheduled.push(reasonFor("routine", routine.id, "invalid_time_window", occurrenceKey));
        continue;
      }
      const clippedPreferred = clipInterval(preferred, state.horizon);
      if (!clippedPreferred) continue;
      const partial = latestPartialMinutes(
        "routine",
        routine.id,
        input.executionHistory,
        occurrenceKey,
      );
      const duration = Math.max(input.rules.timeQuantumMinutes, baseDuration - partial);
      const context = reachableContextKeys("routine", routine.id, state.adjacency);
      const item: WorkItem = {
        key: occurrenceKey,
        entityType: "routine",
        entityId: routine.id,
        occurrenceKey,
        schedulingType: routine.schedulingType,
        durationMinutes: duration,
        overdue: false,
        preferredInterval: clippedPreferred,
        localDate: date,
        contextKeys: context,
        strategicWeight: strategicWeight(context, goals, projects),
        habitPressure: 0,
        urgency: 0,
        effectivePriority: 0,
        rankIndex: Number.MAX_SAFE_INTEGER,
        routine,
      };
      const unsupported = unsupportedHardConstraintIds(item, input);
      if (unsupported.length) {
        unscheduled.push(
          reasonFor("routine", routine.id, "unsupported_hard_constraint", occurrenceKey, unsupported),
        );
        continue;
      }
      items.push(item);
    }
  }

  applyHabitPressure(items, input);
  for (const item of items) {
    item.effectivePriority =
      priorityBase(item.task, item.schedulingType) + item.strategicWeight + item.habitPressure;
  }
  return { items, unscheduled };
}

function globalAndScopedBreakMinutes(item: WorkItem, state: SchedulerState): number {
  let value = state.globalMinimumBreakMinutes;
  for (const constraint of state.input.constraints) {
    if (
      constraint.strength === "hard" &&
      constraint.kind === "minimum_break" &&
      constraintApplies(constraint, item)
    ) {
      const minutes = ruleMinutes(constraint);
      if (minutes !== null) value = Math.max(value, minutes);
    }
  }
  return value;
}

function maxDailyLoadMinutes(item: WorkItem, state: SchedulerState): number | undefined {
  let limit = state.globalMaxDailyLoadMinutes;
  for (const constraint of state.input.constraints) {
    if (
      constraint.strength === "hard" &&
      constraint.kind === "max_daily_load" &&
      constraintApplies(constraint, item)
    ) {
      const minutes = ruleMinutes(constraint);
      if (minutes !== null) limit = limit === undefined ? minutes : Math.min(limit, minutes);
    }
  }
  return limit;
}

function scopedHardIntervals(item: WorkItem, state: SchedulerState): {
  allowed: Interval[];
  blockedConstraintIds: string[];
  malformedConstraintIds: string[];
} {
  let allowed = state.baseWorkIntervals;
  const blockedConstraintIds: string[] = [];
  const malformedConstraintIds: string[] = [];
  for (const constraint of state.input.constraints) {
    if (
      constraint.strength !== "hard" ||
      isGlobalConstraint(constraint) ||
      !constraintApplies(constraint, item)
    ) continue;
    if (
      constraint.kind !== "availability" &&
      constraint.kind !== "work_window" &&
      constraint.kind !== "preferred_window" &&
      constraint.kind !== "blocked_time"
    ) continue;
    const windows = windowsFromConstraint(
      constraint,
      state.dates,
      state.input.timezone,
      state.horizon,
    );
    if (windows === null) {
      malformedConstraintIds.push(constraint.id);
      continue;
    }
    if (constraint.kind === "blocked_time") {
      allowed = subtractIntervals(allowed, windows);
      blockedConstraintIds.push(constraint.id);
    } else {
      allowed = intersectIntervalSets(allowed, windows);
      blockedConstraintIds.push(constraint.id);
    }
  }
  if (item.entityType === "routine" && item.schedulingType === "fixed" && item.preferredInterval) {
    allowed = intersectIntervalSets(allowed, [item.preferredInterval]);
  }
  return { allowed, blockedConstraintIds, malformedConstraintIds };
}

function previousBlockFor(item: WorkItem, state: SchedulerState): PlannedBlock | undefined {
  return state.previousByKey.get(item.key);
}

function preferredWorkIntervalsForDate(state: SchedulerState, date: string): Interval[] {
  const windows = state.input.planningPreferences.preferredWorkWindows ?? [];
  return windows
    .map((window) => intervalForLocalWindow(date, window, state.input.timezone))
    .filter((value): value is Interval => value !== null)
    .map((interval) => clipInterval(interval, state.horizon))
    .filter((value): value is Interval => value !== null);
}

function energyPreferenceIntervals(
  item: WorkItem,
  state: SchedulerState,
  date: string,
): Interval[] {
  const preferences = state.input.planningPreferences.energyPreferences;
  const byType = preferences?.preferredWindowsByEntityType;
  if (!byType || typeof byType !== "object") return [];
  const raw = (byType as Record<string, unknown>)[item.entityType];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (window): window is SchedulerWindow =>
        Boolean(window) &&
        typeof window === "object" &&
        typeof (window as Record<string, unknown>).start === "string" &&
        typeof (window as Record<string, unknown>).end === "string",
    )
    .map((window) => intervalForLocalWindow(date, window, state.input.timezone))
    .filter((value): value is Interval => value !== null);
}

function scheduledMinutesOnDate(
  date: string,
  placements: Placement[],
  timezone: string,
): number {
  return placements
    .filter((placement) => dateKeyAt(placement.start, timezone) === date)
    .reduce((total, placement) => total + (placement.end - placement.start) / MINUTE, 0);
}

function minimumGapMinutes(candidate: Interval, obstacles: Interval[]): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (const obstacle of obstacles) {
    if (overlaps(candidate, obstacle)) return 0;
    const gap = obstacle.end <= candidate.start
      ? candidate.start - obstacle.end
      : obstacle.start - candidate.end;
    if (gap >= 0) minimum = Math.min(minimum, gap / MINUTE);
  }
  return minimum;
}

function sharesContext(left: WorkItem, right: WorkItem): boolean {
  for (const key of left.contextKeys) if (right.contextKeys.has(key)) return true;
  return false;
}

function candidateScore(
  item: WorkItem,
  candidate: Interval,
  sourceInterval: Interval,
  placements: Placement[],
  state: SchedulerState,
): number {
  let score = 0;
  const previous = previousBlockFor(item, state);
  const previousStart = previous ? parseInstant(previous.start) : null;
  if (previousStart !== null && previousStart === candidate.start) score += 100;
  else if (previousStart !== null) score -= 40;

  if (item.preferredInterval) {
    score += contains(item.preferredInterval, candidate) ? 60 : -30;
  }

  const localDate = dateKeyAt(candidate.start, state.input.timezone);
  const preferredWork = preferredWorkIntervalsForDate(state, localDate);
  if (preferredWork.length) {
    score += preferredWork.some((window) => contains(window, candidate)) ? 30 : -30;
  }

  const energyWindows = energyPreferenceIntervals(item, state, localDate);
  if (energyWindows.some((window) => contains(window, candidate))) score += 20;

  for (const constraint of state.input.constraints) {
    if (constraint.strength !== "soft" || !constraintApplies(constraint, item)) continue;
    if (
      constraint.kind === "preferred_window" ||
      constraint.kind === "work_window" ||
      constraint.kind === "availability" ||
      constraint.kind === "blocked_time"
    ) {
      const windows = windowsFromConstraint(
        constraint,
        state.dates,
        state.input.timezone,
        state.horizon,
      );
      if (!windows) continue;
      if (constraint.kind === "blocked_time") {
        if (windows.some((window) => overlaps(window, candidate))) score -= 30;
      } else {
        score += windows.some((window) => contains(window, candidate)) ? 30 : -30;
      }
    }
    if (constraint.kind === "max_daily_load") {
      const minutes = ruleMinutes(constraint);
      if (minutes !== null) {
        const projected = scheduledMinutesOnDate(localDate, placements, state.input.timezone) + item.durationMinutes;
        score += projected <= minutes ? 10 : -20;
      }
    }
    if (constraint.kind === "minimum_break") {
      const minutes = ruleMinutes(constraint);
      if (minutes !== null) {
        const obstacles: Interval[] = [
          ...state.fixedIntervals,
          ...placements.map((placement) => ({ start: placement.start, end: placement.end })),
        ];
        score += minimumGapMinutes(candidate, obstacles) >= minutes ? 10 : -20;
      }
    }
  }

  if (
    placements.some((placement) => {
      if (!sharesContext(item, placement.item)) return false;
      const gap = placement.end <= candidate.start
        ? candidate.start - placement.end
        : candidate.end <= placement.start
          ? placement.start - candidate.end
          : 0;
      return gap <= 30 * MINUTE;
    })
  ) score += 10;

  const before = candidate.start - sourceInterval.start;
  const after = sourceInterval.end - candidate.end;
  if ((before > 0 && before < 20 * MINUTE) || (after > 0 && after < 20 * MINUTE)) score -= 25;

  if (item.due !== undefined && !item.overdue) {
    const asOf = parseInstant(state.input.asOf)!;
    const span = Math.max(MINUTE, item.due - asOf);
    const elapsed = Math.max(0, candidate.start - asOf);
    score -= Math.round(40 * Math.min(1, elapsed / span));
  }
  return score;
}

function placementReason(item: WorkItem, candidate: Interval, state: SchedulerState): string {
  const parts: string[] = [];
  if (item.overdue) parts.push("Overdue");
  else if (item.due !== undefined) {
    const hours = (item.due - parseInstant(state.input.asOf)!) / 3_600_000;
    if (hours <= 24) parts.push("Due within 24h");
    else if (hours <= 48) parts.push("Due within 48h");
    else if (hours <= 24 * 7) parts.push("Due within 7d");
  }
  if (item.task?.priority === "high") parts.push("high priority");
  if (item.strategicWeight >= 45) parts.push("critical strategic context");
  else if (item.strategicWeight >= 25) parts.push("high strategic context");
  if (item.habitPressure >= 200) parts.push("cadence-critical routine");
  const previous = previousBlockFor(item, state);
  if (previous && parseInstant(previous.start) === candidate.start) parts.push("retained previous plan position");
  if (item.preferredInterval && contains(item.preferredInterval, candidate)) parts.push("preferred window");
  if (parts.length === 0) parts.push("earliest best-scoring valid block");
  return `${parts.join("; ")}.`;
}

function candidateStarts(
  item: WorkItem,
  intervals: Interval[],
  state: SchedulerState,
): number[] {
  const quantum = state.input.rules.timeQuantumMinutes;
  const duration = item.durationMinutes * MINUTE;
  const starts = new Set<number>();
  const add = (value: number) => starts.add(roundUp(value, quantum));
  for (const interval of intervals) {
    add(interval.start);
    const latest = Math.floor((interval.end - duration) / (quantum * MINUTE)) * quantum * MINUTE;
    if (latest >= interval.start) starts.add(latest);
  }
  const previous = previousBlockFor(item, state);
  const previousStart = previous ? parseInstant(previous.start) : null;
  if (previousStart !== null) add(previousStart);
  if (item.preferredInterval) add(item.preferredInterval.start);
  for (const date of state.dates) {
    for (const window of preferredWorkIntervalsForDate(state, date)) add(window.start);
  }
  return [...starts].sort((a, b) => a - b);
}

function expandedObstacle(interval: Interval, breakMinutes: number): Interval {
  const padding = breakMinutes * MINUTE;
  return { start: interval.start - padding, end: interval.end + padding };
}

function generateCandidates(
  item: WorkItem,
  placements: Placement[],
  state: SchedulerState,
  options: { ignorePlacements?: boolean; ignoreDeadline?: boolean; ignoreDailyLoad?: boolean } = {},
): CandidateResult {
  const rejects = new Set<UnscheduledReasonCode>();
  const blockingConstraintIds = new Set<string>();
  const scoped = scopedHardIntervals(item, state);
  for (const id of scoped.blockedConstraintIds) blockingConstraintIds.add(id);
  if (scoped.malformedConstraintIds.length) {
    for (const id of scoped.malformedConstraintIds) blockingConstraintIds.add(id);
    rejects.add("hard_constraint_conflict");
    return { candidates: [], rejects, blockingConstraintIds };
  }

  let intervals = scoped.allowed;
  if (item.due !== undefined && !item.overdue && !options.ignoreDeadline) {
    intervals = intervals
      .map((interval) => clipInterval(interval, { start: state.horizon.start, end: item.due! }))
      .filter((value): value is Interval => value !== null);
  }

  const breakMinutes = globalAndScopedBreakMinutes(item, state);
  const obstacles: Interval[] = state.fixedIntervals.map((fixed) => expandedObstacle(fixed, breakMinutes));
  if (!options.ignorePlacements) {
    obstacles.push(...placements.map((placement) => expandedObstacle(placement, breakMinutes)));
  }
  intervals = subtractIntervals(intervals, obstacles);

  const duration = item.durationMinutes * MINUTE;
  const maxLoad = maxDailyLoadMinutes(item, state);
  const candidates: Candidate[] = [];
  for (const start of candidateStarts(item, intervals, state)) {
    const end = start + duration;
    const sourceInterval = intervals.find((interval) => start >= interval.start && end <= interval.end);
    if (!sourceInterval) continue;
    const candidate = { start, end };
    if (maxLoad !== undefined && !options.ignoreDailyLoad) {
      const date = dateKeyAt(start, state.input.timezone);
      const projected = scheduledMinutesOnDate(date, placements, state.input.timezone) + item.durationMinutes;
      if (projected > maxLoad) {
        rejects.add("daily_load_limit");
        continue;
      }
    }
    candidates.push({
      ...candidate,
      sourceInterval,
      score: candidateScore(item, candidate, sourceInterval, placements, state),
      reason: placementReason(item, candidate, state),
    });
  }

  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.start - b.start ||
      a.end - b.end ||
      item.entityId.localeCompare(item.entityId) ||
      (item.occurrenceKey ?? "").localeCompare(item.occurrenceKey ?? ""),
  );
  return { candidates, rejects, blockingConstraintIds };
}

function compareWorkItems(a: WorkItem, b: WorkItem): number {
  return (
    b.urgency - a.urgency ||
    b.effectivePriority - a.effectivePriority ||
    (a.due ?? Number.POSITIVE_INFINITY) - (b.due ?? Number.POSITIVE_INFINITY) ||
    (a.schedulingType === b.schedulingType ? 0 : a.schedulingType === "optional" ? 1 : -1) ||
    a.entityType.localeCompare(b.entityType) ||
    a.entityId.localeCompare(b.entityId) ||
    (a.occurrenceKey ?? "").localeCompare(b.occurrenceKey ?? "")
  );
}

function placementBlocksCandidate(candidate: Candidate, placement: Placement, breakMinutes: number): boolean {
  return overlaps(candidate, expandedObstacle(placement, breakMinutes));
}

function tryPlace(
  item: WorkItem,
  placements: Placement[],
  state: SchedulerState,
  depth: number,
): Placement[] | null {
  const direct = generateCandidates(item, placements, state).candidates[0];
  if (direct) return [...placements, { ...direct, item }];
  if (depth >= state.input.rules.maxRepairDepth) return null;

  const repairCandidates = generateCandidates(item, placements, state, { ignorePlacements: true })
    .candidates.slice(0, state.input.rules.maxRepairCandidates);
  const breakMinutes = globalAndScopedBreakMinutes(item, state);

  for (const candidate of repairCandidates) {
    const blockers = placements.filter((placement) =>
      placementBlocksCandidate(candidate, placement, breakMinutes),
    );
    if (
      blockers.length === 0 ||
      blockers.length > state.input.rules.maxDisplacedBlocks ||
      blockers.some(
        (placement) => placement.locked || placement.item.rankIndex <= item.rankIndex,
      )
    ) continue;

    let trial = placements.filter((placement) => !blockers.includes(placement));
    trial.push({ ...candidate, item });
    let success = true;
    for (const blocker of [...blockers].sort((a, b) => a.item.rankIndex - b.item.rankIndex)) {
      const replaced = tryPlace(blocker.item, trial, state, depth + 1);
      if (!replaced) {
        success = false;
        break;
      }
      trial = replaced;
    }
    if (success) return trial;
  }
  return null;
}

function reasonMessage(code: UnscheduledReasonCode): string {
  const messages: Record<UnscheduledReasonCode, string> = {
    missing_duration: "No deterministic duration is available.",
    invalid_duration: "The configured duration is invalid.",
    invalid_time_window: "The configured time window is invalid.",
    outside_planning_horizon: "The work falls outside the planning horizon.",
    deadline_infeasible: "No valid block can finish before the deadline.",
    hard_constraint_conflict: "Hard constraints leave no valid scheduling window.",
    unsupported_hard_constraint: "An applicable hard constraint is not supported by this scheduler version.",
    daily_load_limit: "Daily load limits leave no valid capacity.",
    no_available_capacity: "No available interval can fit this work.",
    routine_window_unavailable: "No valid interval exists in the routine window.",
    routine_occurrence_skipped: "This routine occurrence was explicitly skipped.",
    fixed_task_missing_time: "A fixed task has no explicit fixed-time representation; use an Event or flexible Task.",
    displaced_by_higher_priority: "Higher-priority work consumed the remaining feasible capacity.",
    optional_capacity_exhausted: "No capacity remains for optional work.",
  };
  return messages[code];
}

function reasonFor(
  entityType: "task" | "routine",
  entityId: string,
  code: UnscheduledReasonCode,
  occurrenceKey?: string,
  blockingConstraintIds?: string[],
): UnscheduledItem {
  return {
    entityType,
    entityId,
    occurrenceKey,
    code,
    message: reasonMessage(code),
    blockingConstraintIds: blockingConstraintIds?.length ? [...blockingConstraintIds].sort() : undefined,
  };
}

function classifyUnscheduled(item: WorkItem, placements: Placement[], state: SchedulerState): UnscheduledItem {
  const normal = generateCandidates(item, placements, state);
  const noPlacements = generateCandidates(item, placements, state, { ignorePlacements: true });
  const withoutDailyLimit = generateCandidates(item, placements, state, { ignoreDailyLoad: true });
  if (normal.rejects.has("hard_constraint_conflict") || noPlacements.rejects.has("hard_constraint_conflict")) {
    return reasonFor(
      item.entityType,
      item.entityId,
      "hard_constraint_conflict",
      item.occurrenceKey,
      [...noPlacements.blockingConstraintIds],
    );
  }
  if (normal.rejects.has("daily_load_limit") && withoutDailyLimit.candidates.length > 0) {
    return reasonFor(item.entityType, item.entityId, "daily_load_limit", item.occurrenceKey);
  }
  if (item.due !== undefined && !item.overdue) {
    const withoutDeadline = generateCandidates(item, placements, state, {
      ignorePlacements: true,
      ignoreDeadline: true,
    });
    if (noPlacements.candidates.length === 0 && withoutDeadline.candidates.length > 0) {
      return reasonFor(item.entityType, item.entityId, "deadline_infeasible", item.occurrenceKey);
    }
  }
  if (
    item.entityType === "routine" &&
    item.preferredInterval &&
    item.schedulingType === "fixed" &&
    noPlacements.candidates.length === 0
  ) {
    return reasonFor(item.entityType, item.entityId, "routine_window_unavailable", item.occurrenceKey);
  }
  if (item.schedulingType === "optional") {
    return reasonFor(item.entityType, item.entityId, "optional_capacity_exhausted", item.occurrenceKey);
  }
  return reasonFor(item.entityType, item.entityId, "no_available_capacity", item.occurrenceKey);
}

function previousKeyForBlock(block: PlannedBlock, timezone: string): string | null {
  if (block.entityType === "task") return `task:${block.entityId}`;
  const start = parseInstant(block.start);
  if (start === null) return null;
  return `routine:${block.entityId}:${dateKeyAt(start, timezone)}`;
}

function previousBlocks(input: NormalizedSchedulerInput): Map<string, PlannedBlock> {
  const result = new Map<string, PlannedBlock>();
  for (const block of input.previousActivePlan?.blocks ?? []) {
    if (block.state !== "planned") continue;
    const key = previousKeyForBlock(block, input.timezone);
    if (key && !result.has(key)) result.set(key, block);
  }
  return result;
}

function isInProgress(item: WorkItem, input: NormalizedSchedulerInput): boolean {
  return input.executionHistory.some(
    (execution) =>
      execution.entityType === item.entityType &&
      execution.entityId === item.entityId &&
      (item.occurrenceKey ? execution.occurrenceKey === item.occurrenceKey : true) &&
      Boolean(execution.startedAt) &&
      !execution.endedAt &&
      execution.status !== "skipped" &&
      execution.status !== "cancelled",
  );
}

function stableBlockId(planId: string, item: WorkItem): string {
  return `block:${planId}:${item.entityType}:${item.entityId}:${item.occurrenceKey ?? "0"}`;
}

function sortUnscheduled(values: UnscheduledItem[]): UnscheduledItem[] {
  return [...values].sort(
    (a, b) =>
      a.entityType.localeCompare(b.entityType) ||
      a.entityId.localeCompare(b.entityId) ||
      (a.occurrenceKey ?? "").localeCompare(b.occurrenceKey ?? "") ||
      a.code.localeCompare(b.code),
  );
}

function buildState(input: NormalizedSchedulerInput): {
  state: SchedulerState;
  diagnostics: SchedulerDiagnostic[];
} {
  const horizon = {
    start: parseInstant(input.window.start)!,
    end: parseInstant(input.window.end)!,
  };
  const dates = localDatesForWindow(horizon.start, horizon.end, input.timezone);
  const working = baseWorkingIntervals(input, dates, horizon);
  const hard = applyGlobalHardConstraints(input, dates, horizon, working);
  const fixed = buildFixedIntervals(input, dates, horizon);
  return {
    state: {
      input,
      horizon,
      dates,
      baseWorkIntervals: hard.intervals,
      fixedIntervals: fixed.intervals,
      globalMinimumBreakMinutes: hard.minimumBreakMinutes,
      globalMaxDailyLoadMinutes: hard.maxDailyLoadMinutes,
      previousByKey: previousBlocks(input),
      adjacency: buildAdjacency(input.relationships),
      contextByItemKey: new Map(),
    },
    diagnostics: fixed.diagnostics,
  };
}

export class LifeOSDeterministicScheduler implements DeterministicScheduler {
  createPlan(rawInput: SchedulerInput): SchedulePlan {
    const input = normalizeSchedulerInput(rawInput);
    const inputFingerprint = fingerprintSchedulerInput(input);
    const planId = `plan:${inputFingerprint.slice(0, 32)}`;
    const { state, diagnostics } = buildState(input);
    const built = buildWorkItems(input, state);
    const items = built.items;

    // A deadline that has no feasible fixed-capacity slot receives the deadline-risk band
    // before ordering so it gets the first opportunity to displace lower-ranked flexible work.
    for (const item of items) {
      if (item.due !== undefined && !item.overdue) {
        const feasible = generateCandidates(item, [], state).candidates.length > 0;
        if (!feasible) item.urgency += 900;
      }
    }

    items.sort(compareWorkItems);
    items.forEach((item, index) => {
      item.rankIndex = index;
      state.contextByItemKey.set(item.key, item.contextKeys);
    });

    let placements: Placement[] = [];
    const scheduledKeys = new Set<string>();

    // In-progress work is reality, not a future optimization target. Preserve its existing
    // planned interval when one exists and reserve that interval before all new placement.
    for (const item of items) {
      if (!isInProgress(item, input)) continue;
      const previous = previousBlockFor(item, state);
      if (!previous) continue;
      const start = parseInstant(previous.start);
      const end = parseInstant(previous.end);
      if (start === null || end === null || end <= start) continue;
      const interval = { start, end };
      if (!clipInterval(interval, state.horizon)) continue;
      if (state.fixedIntervals.some((fixed) => overlaps(fixed, interval))) {
        diagnostics.push({
          code: "in_progress_hard_conflict",
          message: `In-progress ${item.entityType} ${item.entityId} overlaps a fixed commitment.`,
          entityIds: [item.entityId],
        });
      }
      placements.push({
        ...interval,
        item,
        score: Number.MAX_SAFE_INTEGER,
        reason: "In-progress block retained.",
        locked: true,
      });
      scheduledKeys.add(item.key);
    }

    // Reserve still-valid future blocks from the previous active plan before placing new work.
    // They remain movable: higher-ranked work may displace them through bounded repair, while
    // unchanged plans stay stable without making previous blocks hard commitments.
    const asOf = parseInstant(input.asOf)!;
    for (const item of items) {
      if (scheduledKeys.has(item.key)) continue;
      const previous = previousBlockFor(item, state);
      if (!previous) continue;
      const start = parseInstant(previous.start);
      const end = parseInstant(previous.end);
      if (start === null || end === null || end <= start || start < asOf) continue;
      if (end - start !== item.durationMinutes * MINUTE) continue;
      const exact = generateCandidates(item, placements, state).candidates.find(
        (candidate) => candidate.start === start && candidate.end === end,
      );
      if (!exact) continue;
      placements.push({ ...exact, item });
      scheduledKeys.add(item.key);
    }

    const unscheduled = [...built.unscheduled];
    for (const item of items) {
      if (scheduledKeys.has(item.key)) continue;
      const result = tryPlace(item, placements, state, 0);
      if (result) {
        placements = result;
        scheduledKeys.add(item.key);
      } else {
        unscheduled.push(classifyUnscheduled(item, placements, state));
      }
    }

    placements.sort(
      (a, b) =>
        a.start - b.start ||
        a.end - b.end ||
        a.item.entityType.localeCompare(b.item.entityType) ||
        a.item.entityId.localeCompare(b.item.entityId) ||
        (a.item.occurrenceKey ?? "").localeCompare(b.item.occurrenceKey ?? ""),
    );

    const blocks: PlannedBlock[] = placements.map((placement) => ({
      id: stableBlockId(planId, placement.item),
      planId,
      entityType: placement.item.entityType,
      entityId: placement.item.entityId,
      start: iso(placement.start),
      end: iso(placement.end),
      reason: placement.reason,
      state: "planned",
    }));

    const previous = input.previousActivePlan;
    const previousComparable = (previous?.blocks ?? [])
      .filter((block) => block.state === "planned")
      .map((block) => ({
        entityType: block.entityType,
        entityId: block.entityId,
        start: block.start,
        end: block.end,
      }))
      .sort((a, b) => a.start.localeCompare(b.start) || a.entityId.localeCompare(b.entityId));
    const currentComparable = blocks
      .map((block) => ({
        entityType: block.entityType,
        entityId: block.entityId,
        start: block.start,
        end: block.end,
      }))
      .sort((a, b) => a.start.localeCompare(b.start) || a.entityId.localeCompare(b.entityId));
    const reusedPreviousPlan =
      previous?.plan.inputFingerprint === inputFingerprint &&
      JSON.stringify(previousComparable) === JSON.stringify(currentComparable);

    const plan: Plan = reusedPreviousPlan
      ? { ...previous!.plan }
      : {
          id: planId,
          windowStart: input.window.start,
          windowEnd: input.window.end,
          generatedAt: input.asOf,
          schedulerVersion: input.schedulerVersion,
          inputFingerprint,
          status: "active",
        };

    const finalUnscheduled = sortUnscheduled(unscheduled);
    const unscheduledEntityIds = [...new Set(finalUnscheduled.map((item) => item.entityId))].sort();
    diagnostics.sort(
      (a, b) =>
        a.code.localeCompare(b.code) ||
        (a.entityIds?.join(":") ?? "").localeCompare(b.entityIds?.join(":") ?? ""),
    );

    return {
      plan: Object.freeze(plan),
      blocks: Object.freeze(blocks.map((block) => Object.freeze(block))) as PlannedBlock[],
      unscheduled: Object.freeze(finalUnscheduled.map((item) => Object.freeze(item))) as UnscheduledItem[],
      unscheduledEntityIds: Object.freeze(unscheduledEntityIds) as string[],
      diagnostics: Object.freeze(diagnostics.map((item) => Object.freeze(item))) as SchedulerDiagnostic[],
      reusedPreviousPlan,
    };
  }
}

export function createDeterministicScheduler(): DeterministicScheduler {
  return new LifeOSDeterministicScheduler();
}
