import type {
  Constraint,
  Course,
  EntityRelationship,
  EntityType,
  Event,
  ExecutionRecord,
  Goal,
  Habit,
  HealthMetric,
  Plan,
  PlannedBlock,
  PlanningPreferences,
  Project,
  Routine,
  Task,
} from "@lifeos/core";
import {
  createDeterministicScheduler,
  DEFAULT_SCHEDULER_RULES,
  type DeterministicScheduler,
  type SchedulePlan,
  type SchedulerRules,
  type SchedulerWindow,
} from "@lifeos/scheduler";
import type { SqlExecutorLike } from "./schema";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

type EntityPayload =
  | Event
  | Task
  | Routine
  | Goal
  | Project
  | Course
  | Habit
  | HealthMetric
  | Constraint;

interface EntityRow extends Record<string, SqlScalar> {
  entity_type: EntityType;
  payload: string;
}

interface RelationshipRow extends Record<string, SqlScalar> {
  id: string;
  relationship_type: EntityRelationship["type"];
  from_type: EntityType;
  from_id: string;
  to_type: EntityType;
  to_id: string;
  role: string | null;
  created_at: string;
}

interface SystemStateRow extends Record<string, SqlScalar> {
  payload: string;
}

interface ExecutionRow extends Record<string, SqlScalar> {
  id: string;
  entity_type: ExecutionRecord["entityType"];
  entity_id: string;
  planned_block_id: string | null;
  occurrence_key: string | null;
  started_at: string | null;
  ended_at: string | null;
  status: ExecutionRecord["status"];
  actual_minutes: number | null;
  metrics: string | null;
  recorded_at: string;
  source: ExecutionRecord["source"];
}

interface PlanRow extends Record<string, SqlScalar> {
  id: string;
  window_start: string;
  window_end: string;
  generated_at: string;
  scheduler_version: string;
  input_fingerprint: string;
  status: Plan["status"];
}

interface PlannedBlockRow extends Record<string, SqlScalar> {
  id: string;
  plan_id: string;
  entity_type: PlannedBlock["entityType"];
  entity_id: string;
  start_at: string;
  end_at: string;
  reason: string | null;
  state: PlannedBlock["state"];
}

export interface PersistedPlan {
  plan: Plan;
  blocks: PlannedBlock[];
}

export interface SchedulerStorage {
  sql: SqlExecutorLike;
  transaction<T>(callback: () => T): T;
}

export interface RegeneratePlanOptions {
  window?: SchedulerWindow;
  asOf?: string;
  schedulerVersion?: string;
  rules?: Partial<SchedulerRules> & {
    workingWindows?: Record<number, SchedulerWindow[]>;
  };
}

export interface PersistedPlanEvaluation {
  previous: PersistedPlan | null;
  result: SchedulePlan;
}

interface SchedulerDomainState {
  events: Event[];
  tasks: Task[];
  routines: Routine[];
  goals: Goal[];
  projects: Project[];
  courses: Course[];
  habits: Habit[];
  healthMetrics: HealthMetric[];
  constraints: Constraint[];
  relationships: EntityRelationship[];
  planningPreferences: PlanningPreferences;
  executionHistory: ExecutionRecord[];
}

const DEFAULT_PLAN_DAYS = 7;

function parseJson<T>(value: string): T {
  return JSON.parse(value) as T;
}

function rowToPlan(row: PlanRow): Plan {
  return {
    id: row.id,
    windowStart: row.window_start,
    windowEnd: row.window_end,
    generatedAt: row.generated_at,
    schedulerVersion: row.scheduler_version,
    inputFingerprint: row.input_fingerprint,
    status: row.status,
  };
}

function rowToBlock(row: PlannedBlockRow): PlannedBlock {
  return {
    id: row.id,
    planId: row.plan_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    start: row.start_at,
    end: row.end_at,
    reason: row.reason ?? undefined,
    state: row.state,
  };
}

export function readActivePlan(sql: SqlExecutorLike): PersistedPlan | null {
  const row = sql
    .exec<PlanRow>(
      `SELECT id, window_start, window_end, generated_at, scheduler_version,
              input_fingerprint, status
       FROM plans
       WHERE status = 'active'
       ORDER BY generated_at DESC, id ASC
       LIMIT 1`,
    )
    .toArray()[0];
  if (!row) return null;

  const blocks = sql
    .exec<PlannedBlockRow>(
      `SELECT id, plan_id, entity_type, entity_id, start_at, end_at, reason, state
       FROM planned_blocks
       WHERE plan_id = ?
       ORDER BY start_at ASC, end_at ASC, id ASC`,
      row.id,
    )
    .toArray()
    .map(rowToBlock);

  return { plan: rowToPlan(row), blocks };
}

function fallbackPlanningPreferences(): PlanningPreferences {
  return {
    timezone: "UTC",
    dayStartsAt: DEFAULT_SCHEDULER_RULES.dayStartsAt,
    dayEndsAt: DEFAULT_SCHEDULER_RULES.dayEndsAt,
    defaultMinimumBreakMinutes: DEFAULT_SCHEDULER_RULES.minimumBreakMinutes,
  };
}

export function readPlanningPreferences(sql: SqlExecutorLike): PlanningPreferences {
  const row = sql
    .exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = 'planning_preferences'",
    )
    .toArray()[0];
  if (!row) return fallbackPlanningPreferences();

  try {
    const value = parseJson<Partial<PlanningPreferences>>(row.payload);
    if (
      typeof value.timezone !== "string" ||
      typeof value.dayStartsAt !== "string" ||
      typeof value.dayEndsAt !== "string" ||
      typeof value.defaultMinimumBreakMinutes !== "number"
    ) {
      return fallbackPlanningPreferences();
    }
    return value as PlanningPreferences;
  } catch {
    return fallbackPlanningPreferences();
  }
}

function loadDomainState(sql: SqlExecutorLike): SchedulerDomainState {
  const state: SchedulerDomainState = {
    events: [],
    tasks: [],
    routines: [],
    goals: [],
    projects: [],
    courses: [],
    habits: [],
    healthMetrics: [],
    constraints: [],
    relationships: [],
    planningPreferences: readPlanningPreferences(sql),
    executionHistory: [],
  };

  for (const row of sql
    .exec<EntityRow>("SELECT entity_type, payload FROM entities ORDER BY entity_type, id")
    .toArray()) {
    const payload = parseJson<EntityPayload>(row.payload);
    if (row.entity_type === "event") state.events.push(payload as Event);
    if (row.entity_type === "task") state.tasks.push(payload as Task);
    if (row.entity_type === "routine") state.routines.push(payload as Routine);
    if (row.entity_type === "goal") state.goals.push(payload as Goal);
    if (row.entity_type === "project") state.projects.push(payload as Project);
    if (row.entity_type === "course") state.courses.push(payload as Course);
    if (row.entity_type === "habit") state.habits.push(payload as Habit);
    if (row.entity_type === "health_metric") state.healthMetrics.push(payload as HealthMetric);
    if (row.entity_type === "constraint") state.constraints.push(payload as Constraint);
  }

  state.relationships = sql
    .exec<RelationshipRow>(
      `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at
       FROM relationships
       ORDER BY id ASC`,
    )
    .toArray()
    .map((row) => ({
      id: row.id,
      type: row.relationship_type,
      from: { entityType: row.from_type, entityId: row.from_id },
      to: { entityType: row.to_type, entityId: row.to_id },
      role: row.role ?? undefined,
      createdAt: row.created_at,
    }));

  state.executionHistory = sql
    .exec<ExecutionRow>(
      `SELECT id, entity_type, entity_id, planned_block_id, occurrence_key,
              started_at, ended_at, status, actual_minutes, metrics, recorded_at, source
       FROM execution_history
       ORDER BY recorded_at ASC, id ASC`,
    )
    .toArray()
    .map((row) => ({
      id: row.id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      plannedBlockId: row.planned_block_id ?? undefined,
      occurrenceKey: row.occurrence_key ?? undefined,
      startedAt: row.started_at ?? undefined,
      endedAt: row.ended_at ?? undefined,
      status: row.status,
      actualMinutes: row.actual_minutes ?? undefined,
      metrics: row.metrics ? parseJson<Record<string, number>>(row.metrics) : undefined,
      recordedAt: row.recorded_at,
      source: row.source,
    }));

  return state;
}

function defaultWindow(asOf: string): SchedulerWindow {
  const start = Date.parse(asOf);
  if (!Number.isFinite(start)) throw new RangeError("Plan asOf is invalid");
  return {
    start: new Date(start).toISOString(),
    end: new Date(start + DEFAULT_PLAN_DAYS * 86_400_000).toISOString(),
  };
}

function resolveRegenerationWindow(
  options: RegeneratePlanOptions,
  previous: PersistedPlan | null,
): { asOf: string; window: SchedulerWindow } {
  const asOf = options.asOf ?? previous?.plan.generatedAt ?? new Date().toISOString();
  const parsedAsOf = Date.parse(asOf);
  if (!Number.isFinite(parsedAsOf)) throw new RangeError("Plan asOf is invalid");

  const window = options.window ??
    (previous
      ? { start: previous.plan.windowStart, end: previous.plan.windowEnd }
      : defaultWindow(new Date(parsedAsOf).toISOString()));
  if (!Number.isFinite(Date.parse(window.start)) || !Number.isFinite(Date.parse(window.end))) {
    throw new RangeError("Plan window is invalid");
  }

  return { asOf: new Date(parsedAsOf).toISOString(), window };
}

export function evaluatePersistedPlan(
  storage: SchedulerStorage,
  options: RegeneratePlanOptions = {},
  scheduler: DeterministicScheduler = createDeterministicScheduler(),
): PersistedPlanEvaluation {
  const previous = readActivePlan(storage.sql);
  const { asOf, window } = resolveRegenerationWindow(options, previous);
  const state = loadDomainState(storage.sql);

  const result = scheduler.createPlan({
    window,
    asOf,
    schedulerVersion: options.schedulerVersion,
    timezone: state.planningPreferences.timezone,
    events: state.events,
    tasks: state.tasks,
    routines: state.routines,
    goals: state.goals,
    projects: state.projects,
    courses: state.courses,
    habits: state.habits,
    healthMetrics: state.healthMetrics,
    constraints: state.constraints,
    relationships: state.relationships,
    planningPreferences: state.planningPreferences,
    executionHistory: state.executionHistory,
    previousActivePlan: previous ?? undefined,
    rules: options.rules,
  });

  return { previous, result };
}

export function persistEvaluatedPlan(
  storage: SchedulerStorage,
  evaluation: PersistedPlanEvaluation,
  assertCanPersist?: () => void,
): void {
  const { previous, result } = evaluation;
  storage.transaction(() => {
    const current = readActivePlan(storage.sql);
    if ((current?.plan.id ?? null) !== (previous?.plan.id ?? null)) {
      throw new Error("Active plan changed during regeneration");
    }
    assertCanPersist?.();

    if (previous) {
      storage.sql.exec(
        "UPDATE plans SET status = 'superseded' WHERE id = ? AND status = 'active'",
        previous.plan.id,
      );
      storage.sql.exec(
        "UPDATE planned_blocks SET state = 'superseded' WHERE plan_id = ? AND state = 'planned'",
        previous.plan.id,
      );
    }

    storage.sql.exec(
      `INSERT INTO plans
       (id, window_start, window_end, generated_at, scheduler_version, input_fingerprint, status)
       VALUES (?, ?, ?, ?, ?, ?, 'active')`,
      result.plan.id,
      result.plan.windowStart,
      result.plan.windowEnd,
      result.plan.generatedAt,
      result.plan.schedulerVersion,
      result.plan.inputFingerprint,
    );

    for (const block of result.blocks) {
      storage.sql.exec(
        `INSERT INTO planned_blocks
         (id, plan_id, entity_type, entity_id, start_at, end_at, reason, state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        block.id,
        block.planId,
        block.entityType,
        block.entityId,
        block.start,
        block.end,
        block.reason ?? null,
        block.state,
      );
    }
  });
}

export function regeneratePersistedPlan(
  storage: SchedulerStorage,
  options: RegeneratePlanOptions = {},
  scheduler: DeterministicScheduler = createDeterministicScheduler(),
): SchedulePlan {
  const evaluation = evaluatePersistedPlan(storage, options, scheduler);
  if (evaluation.result.reusedPreviousPlan && evaluation.previous) return evaluation.result;
  persistEvaluatedPlan(storage, evaluation);
  return evaluation.result;
}
