import type {
  EntityType,
  LifeOSEntity,
  PlannedBlock,
  PlanningPreferences,
} from "@lifeos/core";
import {
  canonicalStringify,
  createDeterministicScheduler,
  type DeterministicScheduler,
  type SchedulePlan,
  type UnscheduledItem,
} from "@lifeos/scheduler";
import {
  evaluatePersistedPlan,
  persistEvaluatedPlan,
  readActivePlan,
  readPlanningPreferences,
  type PersistedPlan,
  type RegeneratePlanOptions,
  type SchedulerStorage,
} from "./plan-orchestration";
import type { SqlExecutorLike } from "./schema";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface SystemStateRow extends Record<string, SqlScalar> {
  payload: string;
}

interface CountRow extends Record<string, SqlScalar> {
  count: number;
}

export const PLANNING_CONTROL_NAMESPACE = "planning_control";
export const QUIET_DEBOUNCE_MS = 2_000;
export const MAX_COALESCING_MS = 10_000;
export const RETRY_DELAYS_MS = [2_000, 10_000, 30_000, 120_000, 600_000] as const;

export type PlanningTriggerCode =
  | "event_changed"
  | "task_changed"
  | "routine_changed"
  | "goal_changed"
  | "project_changed"
  | "habit_changed"
  | "constraint_changed"
  | "relationship_changed"
  | "planning_preferences_changed"
  | "execution_completed"
  | "execution_partial"
  | "execution_skipped"
  | "legacy_import"
  | "horizon_extended"
  | "scheduler_version_changed"
  | "manual_replan";

export interface PlanningAffectedEntity {
  entityType: EntityType | "execution";
  entityId: string;
  occurrenceKey?: string;
}

export interface PlanningChangeRequest {
  triggerCode: PlanningTriggerCode;
  affectedEntities?: PlanningAffectedEntity[];
  changedFields?: string[];
}

export interface PendingPlanningIntent {
  targetStateVersion: number;
  firstTriggerAt: string;
  lastTriggerAt: string;
  notBefore: string;
  frozenAsOf: string;
  triggerCodes: PlanningTriggerCode[];
  affectedEntities: PlanningAffectedEntity[];
  changedFields: string[];
  retryAttempt: number;
}

export type PlanChangeKind =
  | "added"
  | "moved"
  | "resized"
  | "removed_completed"
  | "removed_skipped"
  | "removed_deleted"
  | "removed_outside_horizon"
  | "became_unscheduled"
  | "became_scheduled";

export interface PlanChangedItem {
  identity: string;
  kind: PlanChangeKind;
  entityType: PlannedBlock["entityType"];
  entityId: string;
  previousStart?: string;
  previousEnd?: string;
  nextStart?: string;
  nextEnd?: string;
  reasonCodes: PlanningTriggerCode[];
}

export interface PlanChangedExplanation {
  previousPlanId?: string;
  planId: string;
  planningStateVersion: number;
  publishedRevision: number;
  evaluatedAt: string;
  triggerCodes: PlanningTriggerCode[];
  affectedEntities: PlanningAffectedEntity[];
  changes: PlanChangedItem[];
  unscheduled: UnscheduledItem[];
}

export interface PlanningEvaluationSummary {
  fingerprint?: string;
  changed: boolean;
  evaluatedAt: string;
  targetStateVersion: number;
}

export interface PlanningControlState {
  version: 1;
  planningStateVersion: number;
  publishedRevision: number;
  status: "idle" | "queued" | "blocked" | "error";
  pending?: PendingPlanningIntent;
  lastEvaluation?: PlanningEvaluationSummary;
  lastChange?: PlanChangedExplanation;
  lastPublishedPlanId?: string;
  lastPublishedUnscheduled: UnscheduledItem[];
  lastError?: {
    message: string;
    at: string;
    retryAttempt: number;
  };
}

export interface PlanningStatusView {
  status: PlanningControlState["status"];
  planningStateVersion: number;
  publishedRevision: number;
  pending?: PendingPlanningIntent;
  lastEvaluation?: PlanningEvaluationSummary;
  lastChange?: PlanChangedExplanation;
  lastError?: PlanningControlState["lastError"];
}

export type PlanningProcessStatus =
  | "idle"
  | "deferred"
  | "barrier"
  | "suppressed"
  | "published"
  | "blocked"
  | "retry_scheduled"
  | "error"
  | "stale";

export interface PlanningProcessResult {
  status: PlanningProcessStatus;
  scheduleAt?: string;
  result?: SchedulePlan;
  planning: PlanningStatusView;
}

export class StalePlanningEvaluationError extends Error {
  constructor() {
    super("Planning state changed during evaluation");
    this.name = "StalePlanningEvaluationError";
  }
}

function defaultControl(): PlanningControlState {
  return {
    version: 1,
    planningStateVersion: 0,
    publishedRevision: 0,
    status: "idle",
    lastPublishedUnscheduled: [],
  };
}

function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

function sortedTriggers(values: PlanningTriggerCode[]): PlanningTriggerCode[] {
  return sortedUnique(values) as PlanningTriggerCode[];
}

function affectedKey(value: PlanningAffectedEntity): string {
  return `${value.entityType}:${value.entityId}:${value.occurrenceKey ?? ""}`;
}

function sortAffected(values: PlanningAffectedEntity[]): PlanningAffectedEntity[] {
  const map = new Map<string, PlanningAffectedEntity>();
  for (const value of values) map.set(affectedKey(value), value);
  return [...map.values()].sort((a, b) => affectedKey(a).localeCompare(affectedKey(b)));
}

function validIso(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new RangeError("Planning timestamp is invalid");
  return parsed;
}

export function readPlanningControl(sql: SqlExecutorLike): PlanningControlState {
  const row = sql
    .exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = ? LIMIT 1",
      PLANNING_CONTROL_NAMESPACE,
    )
    .toArray()[0];
  if (!row) return defaultControl();
  try {
    const parsed = JSON.parse(row.payload) as Partial<PlanningControlState>;
    return {
      version: 1,
      planningStateVersion: Number.isInteger(parsed.planningStateVersion) ? parsed.planningStateVersion! : 0,
      publishedRevision: Number.isInteger(parsed.publishedRevision) ? parsed.publishedRevision! : 0,
      status: parsed.status ?? "idle",
      pending: parsed.pending,
      lastEvaluation: parsed.lastEvaluation,
      lastChange: parsed.lastChange,
      lastPublishedPlanId: parsed.lastPublishedPlanId,
      lastPublishedUnscheduled: Array.isArray(parsed.lastPublishedUnscheduled)
        ? parsed.lastPublishedUnscheduled
        : [],
      lastError: parsed.lastError,
    };
  } catch {
    return defaultControl();
  }
}

export function writePlanningControl(sql: SqlExecutorLike, control: PlanningControlState, at: string): void {
  sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (namespace) DO UPDATE SET
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
    PLANNING_CONTROL_NAMESPACE,
    JSON.stringify(control),
    at,
  );
}

export function planningStatusView(sql: SqlExecutorLike): PlanningStatusView {
  const control = readPlanningControl(sql);
  return {
    status: control.status,
    planningStateVersion: control.planningStateVersion,
    publishedRevision: control.publishedRevision,
    pending: control.pending,
    lastEvaluation: control.lastEvaluation,
    lastChange: control.lastChange,
    lastError: control.lastError,
  };
}

function schedulingProjectionObject(entityType: EntityType, entity: LifeOSEntity): unknown | null {
  if (entityType === "event") {
    const value = entity as Extract<LifeOSEntity, { start: string; end: string }>;
    return {
      id: value.id,
      start: value.start,
      end: value.end,
      recurrence: value.recurrence,
      category: value.category,
      schedulingType: value.schedulingType,
    };
  }
  if (entityType === "task") {
    const value = entity as Extract<LifeOSEntity, { completed: boolean }>;
    return {
      id: value.id,
      due: value.due,
      estimatedMinutes: value.estimatedMinutes,
      priority: value.priority,
      schedulingType: value.schedulingType,
      completed: value.completed,
    };
  }
  if (entityType === "routine") {
    const value = entity as Extract<LifeOSEntity, { daysOfWeek: number[] }>;
    return {
      id: value.id,
      preferredWindow: value.preferredWindow,
      daysOfWeek: [...value.daysOfWeek].sort((a, b) => a - b),
      estimatedMinutes: value.estimatedMinutes,
      schedulingType: value.schedulingType,
      active: value.active,
    };
  }
  if (entityType === "goal") {
    const value = entity as Extract<LifeOSEntity, { horizon: string }>;
    return { id: value.id, status: value.status, priority: value.priority, targetDate: value.targetDate };
  }
  if (entityType === "project") {
    const value = entity as Extract<LifeOSEntity, { description?: string; status: string }>;
    return { id: value.id, status: value.status, priority: value.priority, targetDate: value.targetDate };
  }
  if (entityType === "habit") {
    const value = entity as Extract<LifeOSEntity, { cadence: { period: string; targetCount: number } }>;
    return {
      id: value.id,
      status: value.status,
      cadence: value.cadence,
      minimumDurationMinutes: value.minimumDurationMinutes,
    };
  }
  if (entityType === "constraint") {
    const value = entity as Extract<LifeOSEntity, { enabled: boolean; rule: Record<string, unknown> }>;
    return {
      id: value.id,
      enabled: value.enabled,
      strength: value.strength,
      kind: value.kind,
      scope: value.scope,
      rule: value.rule,
    };
  }
  return null;
}

export function schedulerProjectionForEntity(entityType: EntityType, entity: LifeOSEntity): string | null {
  const projection = schedulingProjectionObject(entityType, entity);
  return projection === null ? null : canonicalStringify(projection);
}

export function schedulerProjectionChanged(
  entityType: EntityType,
  previous: LifeOSEntity | null,
  next: LifeOSEntity | null,
): boolean {
  const before = previous ? schedulerProjectionForEntity(entityType, previous) : null;
  const after = next ? schedulerProjectionForEntity(entityType, next) : null;
  if (before === null && after === null) return false;
  return before !== after;
}

export function triggerForEntity(entityType: EntityType): PlanningTriggerCode | null {
  const map: Partial<Record<EntityType, PlanningTriggerCode>> = {
    event: "event_changed",
    task: "task_changed",
    routine: "routine_changed",
    goal: "goal_changed",
    project: "project_changed",
    habit: "habit_changed",
    constraint: "constraint_changed",
  };
  return map[entityType] ?? null;
}

export function enqueuePlanningChange(
  sql: SqlExecutorLike,
  change: PlanningChangeRequest,
  at: string,
  immediate = false,
): PlanningControlState {
  const atMs = validIso(at);
  const current = readPlanningControl(sql);
  const planningStateVersion = current.planningStateVersion + 1;
  const firstTriggerAt = current.pending?.firstTriggerAt ?? at;
  const firstMs = validIso(firstTriggerAt);
  const notBeforeMs = immediate
    ? atMs
    : Math.min(atMs + QUIET_DEBOUNCE_MS, firstMs + MAX_COALESCING_MS);

  const pending: PendingPlanningIntent = {
    targetStateVersion: planningStateVersion,
    firstTriggerAt,
    lastTriggerAt: at,
    notBefore: new Date(notBeforeMs).toISOString(),
    frozenAsOf: at,
    triggerCodes: sortedTriggers([...(current.pending?.triggerCodes ?? []), change.triggerCode]),
    affectedEntities: sortAffected([
      ...(current.pending?.affectedEntities ?? []),
      ...(change.affectedEntities ?? []),
    ]),
    changedFields: sortedUnique([
      ...(current.pending?.changedFields ?? []),
      ...(change.changedFields ?? []),
    ]),
    retryAttempt: 0,
  };

  const next: PlanningControlState = {
    ...current,
    planningStateVersion,
    status: "queued",
    pending,
    lastError: undefined,
  };
  writePlanningControl(sql, next, at);
  return next;
}

export function hasInProgressActiveBlock(sql: SqlExecutorLike): boolean {
  const row = sql
    .exec<CountRow>(
      `SELECT COUNT(*) AS count
       FROM execution_history started
       JOIN planned_blocks pb ON pb.id = started.planned_block_id
       JOIN plans p ON p.id = pb.plan_id
       WHERE p.status = 'active'
         AND pb.state = 'planned'
         AND started.status = 'started'
         AND NOT EXISTS (
           SELECT 1 FROM execution_history terminal
           WHERE terminal.planned_block_id = started.planned_block_id
             AND terminal.status IN ('completed', 'partial', 'skipped', 'cancelled')
         )`,
    )
    .one();
  return row.count > 0;
}

function localDateKey(iso: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function blockIdentity(block: PlannedBlock, timezone: string): string {
  return block.entityType === "task"
    ? `task:${block.entityId}`
    : `routine:${block.entityId}:${localDateKey(block.start, timezone)}`;
}

function materialBlocks(blocks: PlannedBlock[], timezone: string): unknown[] {
  return blocks
    .filter((block) => block.state === "planned")
    .map((block) => ({
      identity: blockIdentity(block, timezone),
      entityType: block.entityType,
      entityId: block.entityId,
      start: block.start,
      end: block.end,
    }))
    .sort((a, b) => a.identity.localeCompare(b.identity) || a.start.localeCompare(b.start));
}

function materialUnscheduled(items: UnscheduledItem[]): unknown[] {
  return items
    .map((item) => ({
      identity: `${item.entityType}:${item.entityId}:${item.occurrenceKey ?? ""}`,
      code: item.code,
      blockingConstraintIds: item.blockingConstraintIds ? [...item.blockingConstraintIds].sort() : undefined,
    }))
    .sort((a, b) => a.identity.localeCompare(b.identity) || a.code.localeCompare(b.code));
}

export function hasMaterialPlanChange(
  previous: PersistedPlan | null,
  candidate: SchedulePlan,
  previousUnscheduled: UnscheduledItem[],
  timezone: string,
): boolean {
  if (!previous) return true;
  return canonicalStringify({
    blocks: materialBlocks(previous.blocks, timezone),
    unscheduled: materialUnscheduled(previousUnscheduled),
    windowStart: previous.plan.windowStart,
    windowEnd: previous.plan.windowEnd,
  }) !== canonicalStringify({
    blocks: materialBlocks(candidate.blocks, timezone),
    unscheduled: materialUnscheduled(candidate.unscheduled),
    windowStart: candidate.plan.windowStart,
    windowEnd: candidate.plan.windowEnd,
  });
}

function removedKind(triggers: PlanningTriggerCode[]): PlanChangeKind {
  if (triggers.includes("execution_completed") || triggers.includes("task_changed")) return "removed_completed";
  if (triggers.includes("execution_skipped")) return "removed_skipped";
  return "became_unscheduled";
}

export function buildPlanChangedExplanation(
  previous: PersistedPlan | null,
  candidate: SchedulePlan,
  pending: PendingPlanningIntent,
  timezone: string,
  publishedRevision: number,
): PlanChangedExplanation {
  const oldByKey = new Map<string, PlannedBlock>();
  for (const block of previous?.blocks ?? []) {
    if (block.state === "planned") oldByKey.set(blockIdentity(block, timezone), block);
  }
  const newByKey = new Map<string, PlannedBlock>();
  for (const block of candidate.blocks) {
    if (block.state === "planned") newByKey.set(blockIdentity(block, timezone), block);
  }
  const unscheduledKeys = new Set(
    candidate.unscheduled.map((item) =>
      item.entityType === "task"
        ? `task:${item.entityId}`
        : item.occurrenceKey ?? `routine:${item.entityId}`,
    ),
  );

  const reasonCodes = sortedTriggers(pending.triggerCodes);
  const changes: PlanChangedItem[] = [];
  const identities = sortedUnique([...oldByKey.keys(), ...newByKey.keys()]);
  for (const identity of identities) {
    const previousBlock = oldByKey.get(identity);
    const nextBlock = newByKey.get(identity);
    if (!previousBlock && nextBlock) {
      changes.push({
        identity,
        kind: "added",
        entityType: nextBlock.entityType,
        entityId: nextBlock.entityId,
        nextStart: nextBlock.start,
        nextEnd: nextBlock.end,
        reasonCodes,
      });
      continue;
    }
    if (previousBlock && !nextBlock) {
      changes.push({
        identity,
        kind: unscheduledKeys.has(identity) ? "became_unscheduled" : removedKind(reasonCodes),
        entityType: previousBlock.entityType,
        entityId: previousBlock.entityId,
        previousStart: previousBlock.start,
        previousEnd: previousBlock.end,
        reasonCodes,
      });
      continue;
    }
    if (!previousBlock || !nextBlock) continue;
    const moved = previousBlock.start !== nextBlock.start;
    const resized = previousBlock.end !== nextBlock.end && previousBlock.start === nextBlock.start;
    if (moved || resized) {
      changes.push({
        identity,
        kind: moved ? "moved" : "resized",
        entityType: nextBlock.entityType,
        entityId: nextBlock.entityId,
        previousStart: previousBlock.start,
        previousEnd: previousBlock.end,
        nextStart: nextBlock.start,
        nextEnd: nextBlock.end,
        reasonCodes,
      });
    }
  }

  changes.sort((a, b) => a.identity.localeCompare(b.identity) || a.kind.localeCompare(b.kind));
  return {
    previousPlanId: previous?.plan.id,
    planId: candidate.plan.id,
    planningStateVersion: pending.targetStateVersion,
    publishedRevision,
    evaluatedAt: pending.frozenAsOf,
    triggerCodes: reasonCodes,
    affectedEntities: sortAffected(pending.affectedEntities),
    changes,
    unscheduled: [...candidate.unscheduled].sort((a, b) =>
      `${a.entityType}:${a.entityId}:${a.occurrenceKey ?? ""}:${a.code}`.localeCompare(
        `${b.entityType}:${b.entityId}:${b.occurrenceKey ?? ""}:${b.code}`,
      ),
    ),
  };
}

function assertFresh(sql: SqlExecutorLike, targetVersion: number): PlanningControlState {
  const latest = readPlanningControl(sql);
  if (
    latest.planningStateVersion !== targetVersion ||
    latest.pending?.targetStateVersion !== targetVersion
  ) {
    throw new StalePlanningEvaluationError();
  }
  return latest;
}

function suppressCandidate(
  storage: SchedulerStorage,
  targetVersion: number,
  candidate: SchedulePlan,
  at: string,
): void {
  storage.transaction(() => {
    const latest = assertFresh(storage.sql, targetVersion);
    writePlanningControl(storage.sql, {
      ...latest,
      status: "idle",
      pending: undefined,
      lastEvaluation: {
        fingerprint: candidate.plan.inputFingerprint,
        changed: false,
        evaluatedAt: at,
        targetStateVersion: targetVersion,
      },
      lastPublishedPlanId: readActivePlan(storage.sql)?.plan.id,
      lastPublishedUnscheduled: [...candidate.unscheduled],
      lastError: undefined,
    }, at);
  });
}

function scheduleRetry(
  storage: SchedulerStorage,
  targetVersion: number,
  error: unknown,
  at: string,
): PlanningProcessResult {
  let scheduleAt: string | undefined;
  storage.transaction(() => {
    const latest = assertFresh(storage.sql, targetVersion);
    const pending = latest.pending!;
    const message = error instanceof Error ? error.message : "Automatic replanning failed";
    if (pending.retryAttempt >= RETRY_DELAYS_MS.length) {
      writePlanningControl(storage.sql, {
        ...latest,
        status: "error",
        lastError: { message, at, retryAttempt: pending.retryAttempt },
      }, at);
      return;
    }
    const delay = RETRY_DELAYS_MS[pending.retryAttempt]!;
    scheduleAt = new Date(validIso(at) + delay).toISOString();
    writePlanningControl(storage.sql, {
      ...latest,
      status: "queued",
      pending: {
        ...pending,
        notBefore: scheduleAt,
        retryAttempt: pending.retryAttempt + 1,
      },
      lastError: { message, at, retryAttempt: pending.retryAttempt + 1 },
    }, at);
  });
  const planning = planningStatusView(storage.sql);
  return {
    status: planning.status === "error" ? "error" : "retry_scheduled",
    scheduleAt,
    planning,
  };
}

export function processPendingPlanning(
  storage: SchedulerStorage,
  now: string,
  options: Omit<RegeneratePlanOptions, "asOf"> = {},
  scheduler: DeterministicScheduler = createDeterministicScheduler(),
): PlanningProcessResult {
  const nowMs = validIso(now);
  const control = readPlanningControl(storage.sql);
  const pending = control.pending;
  if (!pending) return { status: "idle", planning: planningStatusView(storage.sql) };

  if (nowMs < validIso(pending.notBefore)) {
    return {
      status: "deferred",
      scheduleAt: pending.notBefore,
      planning: planningStatusView(storage.sql),
    };
  }

  if (hasInProgressActiveBlock(storage.sql)) {
    return { status: "barrier", planning: planningStatusView(storage.sql) };
  }

  const targetVersion = pending.targetStateVersion;
  let evaluation;
  try {
    evaluation = evaluatePersistedPlan(
      storage,
      { ...options, asOf: pending.frozenAsOf },
      scheduler,
    );
  } catch (error) {
    if (error instanceof RangeError) {
      storage.transaction(() => {
        const latest = assertFresh(storage.sql, targetVersion);
        writePlanningControl(storage.sql, {
          ...latest,
          status: "blocked",
          lastError: {
            message: error.message,
            at: now,
            retryAttempt: latest.pending?.retryAttempt ?? 0,
          },
        }, now);
      });
      return { status: "blocked", planning: planningStatusView(storage.sql) };
    }
    return scheduleRetry(storage, targetVersion, error, now);
  }

  try {
    assertFresh(storage.sql, targetVersion);
  } catch (error) {
    if (!(error instanceof StalePlanningEvaluationError)) throw error;
    const latest = readPlanningControl(storage.sql);
    return {
      status: "stale",
      scheduleAt: latest.pending?.notBefore,
      planning: planningStatusView(storage.sql),
    };
  }

  const preferences: PlanningPreferences = readPlanningPreferences(storage.sql);
  const previousUnscheduled =
    control.lastPublishedPlanId === evaluation.previous?.plan.id
      ? control.lastPublishedUnscheduled
      : [];
  const material = !evaluation.result.reusedPreviousPlan && hasMaterialPlanChange(
    evaluation.previous,
    evaluation.result,
    previousUnscheduled,
    preferences.timezone,
  );

  if (!material) {
    try {
      suppressCandidate(storage, targetVersion, evaluation.result, now);
      return {
        status: "suppressed",
        result: evaluation.result,
        planning: planningStatusView(storage.sql),
      };
    } catch (error) {
      if (!(error instanceof StalePlanningEvaluationError)) throw error;
      const latest = readPlanningControl(storage.sql);
      return {
        status: "stale",
        scheduleAt: latest.pending?.notBefore,
        planning: planningStatusView(storage.sql),
      };
    }
  }

  const nextRevision = control.publishedRevision + 1;
  const explanation = buildPlanChangedExplanation(
    evaluation.previous,
    evaluation.result,
    pending,
    preferences.timezone,
    nextRevision,
  );

  try {
    persistEvaluatedPlan(storage, evaluation, () => {
      const latest = assertFresh(storage.sql, targetVersion);
      writePlanningControl(storage.sql, {
        ...latest,
        status: "idle",
        pending: undefined,
        publishedRevision: nextRevision,
        lastEvaluation: {
          fingerprint: evaluation.result.plan.inputFingerprint,
          changed: true,
          evaluatedAt: now,
          targetStateVersion: targetVersion,
        },
        lastChange: explanation,
        lastPublishedPlanId: evaluation.result.plan.id,
        lastPublishedUnscheduled: [...evaluation.result.unscheduled],
        lastError: undefined,
      }, now);
    });
  } catch (error) {
    if (error instanceof StalePlanningEvaluationError || (error instanceof Error && error.message === "Active plan changed during regeneration")) {
      const latest = readPlanningControl(storage.sql);
      return {
        status: "stale",
        scheduleAt: latest.pending?.notBefore,
        planning: planningStatusView(storage.sql),
      };
    }
    return scheduleRetry(storage, targetVersion, error, now);
  }

  return {
    status: "published",
    result: evaluation.result,
    planning: planningStatusView(storage.sql),
  };
}
