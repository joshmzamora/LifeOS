import type {
  EntityRelationship,
  EntityType,
  Event,
  ExecutionRecord,
  PlannedBlock,
  Project,
  Task,
} from "@lifeos/core";
import { planningStatusView } from "../automatic-replanning";
import { readActivePlan, readPlanningPreferences } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";
import {
  ATTENTION_CONTROL_NAMESPACE,
  ATTENTION_DEBOUNCE_MS,
  ATTENTION_PREFERENCES_NAMESPACE,
  ATTENTION_SEVERITY_RANK,
  DEFAULT_ATTENTION_PREFERENCES,
  type AttentionControlState,
  type AttentionItem,
  type AttentionKind,
  type AttentionPreferences,
  type AttentionSeverity,
  type AttentionTriggerReason,
  type PushSubscriptionRecord,
} from "./contracts";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface SystemStateRow extends Record<string, SqlScalar> {
  payload: string;
}

interface EntityRow extends Record<string, SqlScalar> {
  entity_type: EntityType;
  id: string;
  payload: string;
  updated_at: string;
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

interface AttentionRow extends Record<string, SqlScalar> {
  id: string;
  dedupe_key: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  status: AttentionItem["status"];
  title: string;
  message: string;
  entity_type: EntityType | null;
  entity_id: string | null;
  planned_block_id: string | null;
  occurrence_key: string | null;
  due_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
  snoozed_until: string | null;
  acknowledged_at: string | null;
  resolved_at: string | null;
  push_eligible: number;
  payload: string;
}

interface SubscriptionRow extends Record<string, SqlScalar> {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  expiration_time: string | null;
  created_at: string;
  updated_at: string;
  disabled_at: string | null;
  failure_count: number;
  last_success_at: string | null;
}

interface PushCountRow extends Record<string, SqlScalar> {
  count: number;
}

interface Candidate {
  dedupeKey: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  title: string;
  message: string;
  entityType?: EntityType;
  entityId?: string;
  plannedBlockId?: string;
  occurrenceKey?: string;
  dueAt?: string;
  pushEligible: boolean;
  payload?: Record<string, unknown>;
}

const PREPARATION_CATEGORIES = new Set(["exam", "presentation", "interview", "appointment", "travel", "flight"]);
const TERMINAL_EXECUTION = new Set<ExecutionRecord["status"]>(["completed", "partial", "skipped", "cancelled"]);

function asIso(value: number): string {
  return new Date(value).toISOString();
}

function validTime(value: string | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function sortedUnique<T extends string>(values: T[]): T[] {
  return [...new Set(values)].sort() as T[];
}

function defaultControl(): AttentionControlState {
  return {
    version: 1,
    status: "idle",
    lastPlanningRevision: 0,
    pushBudgetCount: 0,
  };
}

export function readAttentionControl(sql: SqlExecutorLike): AttentionControlState {
  const row = sql
    .exec<SystemStateRow>("SELECT payload FROM system_state WHERE namespace = ? LIMIT 1", ATTENTION_CONTROL_NAMESPACE)
    .toArray()[0];
  if (!row) return defaultControl();
  try {
    const value = JSON.parse(row.payload) as Partial<AttentionControlState>;
    return {
      version: 1,
      status: value.status ?? "idle",
      pending: value.pending,
      lastEvaluatedAt: value.lastEvaluatedAt,
      nextEvaluationAt: value.nextEvaluationAt,
      lastPlanningRevision: Number.isInteger(value.lastPlanningRevision) ? value.lastPlanningRevision! : 0,
      pushBudgetDate: value.pushBudgetDate,
      pushBudgetCount: Number.isInteger(value.pushBudgetCount) ? value.pushBudgetCount! : 0,
      lastError: value.lastError,
    };
  } catch {
    return defaultControl();
  }
}

export function writeAttentionControl(sql: SqlExecutorLike, control: AttentionControlState, at: string): void {
  sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (namespace) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    ATTENTION_CONTROL_NAMESPACE,
    JSON.stringify(control),
    at,
  );
}

function normalizeClock(value: unknown, fallback: string): string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
}

export function readAttentionPreferences(sql: SqlExecutorLike): AttentionPreferences {
  const row = sql
    .exec<SystemStateRow>("SELECT payload FROM system_state WHERE namespace = ? LIMIT 1", ATTENTION_PREFERENCES_NAMESPACE)
    .toArray()[0];
  if (!row) return DEFAULT_ATTENTION_PREFERENCES;
  try {
    const value = JSON.parse(row.payload) as Partial<AttentionPreferences>;
    const minimum = value.minimumPushSeverity;
    return {
      version: 1,
      pushEnabled: value.pushEnabled === true,
      minimumPushSeverity:
        minimum === "warning" || minimum === "urgent" || minimum === "critical"
          ? minimum
          : DEFAULT_ATTENTION_PREFERENCES.minimumPushSeverity,
      quietHours: {
        start: normalizeClock(value.quietHours?.start, DEFAULT_ATTENTION_PREFERENCES.quietHours.start),
        end: normalizeClock(value.quietHours?.end, DEFAULT_ATTENTION_PREFERENCES.quietHours.end),
      },
      dailyPushBudget:
        Number.isInteger(value.dailyPushBudget) && value.dailyPushBudget! >= 0 && value.dailyPushBudget! <= 20
          ? value.dailyPushBudget!
          : DEFAULT_ATTENTION_PREFERENCES.dailyPushBudget,
      kindEnabled: value.kindEnabled && typeof value.kindEnabled === "object" ? value.kindEnabled : {},
    };
  } catch {
    return DEFAULT_ATTENTION_PREFERENCES;
  }
}

export function updateAttentionPreferences(
  sql: SqlExecutorLike,
  changes: Partial<AttentionPreferences>,
  at: string,
): AttentionPreferences {
  const current = readAttentionPreferences(sql);
  const candidate: AttentionPreferences = {
    ...current,
    ...changes,
    version: 1,
    quietHours: {
      start: normalizeClock(changes.quietHours?.start ?? current.quietHours.start, current.quietHours.start),
      end: normalizeClock(changes.quietHours?.end ?? current.quietHours.end, current.quietHours.end),
    },
    dailyPushBudget:
      Number.isInteger(changes.dailyPushBudget) && changes.dailyPushBudget! >= 0 && changes.dailyPushBudget! <= 20
        ? changes.dailyPushBudget!
        : current.dailyPushBudget,
    kindEnabled: { ...current.kindEnabled, ...(changes.kindEnabled ?? {}) },
  };
  if (!(["warning", "urgent", "critical"] as const).includes(candidate.minimumPushSeverity)) {
    candidate.minimumPushSeverity = current.minimumPushSeverity;
  }
  sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT (namespace) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    ATTENTION_PREFERENCES_NAMESPACE,
    JSON.stringify(candidate),
    at,
  );
  return candidate;
}

export function enqueueAttentionEvaluation(
  sql: SqlExecutorLike,
  reason: AttentionTriggerReason,
  at: string,
  immediate = false,
): AttentionControlState {
  const control = readAttentionControl(sql);
  const existingReasons = control.pending?.reasons ?? [];
  const requested = Date.parse(at) + (immediate ? 0 : ATTENTION_DEBOUNCE_MS);
  const prior = control.pending ? Date.parse(control.pending.notBefore) : Number.POSITIVE_INFINITY;
  control.status = "queued";
  control.pending = {
    notBefore: asIso(Math.min(prior, requested)),
    reasons: sortedUnique([...existingReasons, reason]),
  };
  control.lastError = undefined;
  writeAttentionControl(sql, control, at);
  return control;
}

export function attentionProjectionChanged(
  entityType: EntityType,
  previous: unknown | null,
  next: unknown | null,
): boolean {
  function projection(value: unknown | null): string | null {
    if (!value || typeof value !== "object") return null;
    const entity = value as Record<string, unknown>;
    if (entityType === "task") {
      return JSON.stringify({
        id: entity.id,
        title: entity.title,
        due: entity.due,
        priority: entity.priority,
        completed: entity.completed,
      });
    }
    if (entityType === "event") {
      return JSON.stringify({ id: entity.id, title: entity.title, start: entity.start, end: entity.end, category: entity.category });
    }
    if (entityType === "project") {
      return JSON.stringify({ id: entity.id, title: entity.title, status: entity.status, priority: entity.priority, targetDate: entity.targetDate });
    }
    if (entityType === "goal") {
      return JSON.stringify({ id: entity.id, title: entity.title, status: entity.status, priority: entity.priority, targetDate: entity.targetDate });
    }
    return null;
  }
  const before = projection(previous);
  const after = projection(next);
  if (before === null && after === null) return false;
  return before !== after;
}

function rowToAttention(row: AttentionRow): AttentionItem {
  return {
    id: row.id,
    dedupeKey: row.dedupe_key,
    kind: row.kind,
    severity: row.severity,
    status: row.status,
    title: row.title,
    message: row.message,
    entityType: row.entity_type ?? undefined,
    entityId: row.entity_id ?? undefined,
    plannedBlockId: row.planned_block_id ?? undefined,
    occurrenceKey: row.occurrence_key ?? undefined,
    dueAt: row.due_at ?? undefined,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    snoozedUntil: row.snoozed_until ?? undefined,
    acknowledgedAt: row.acknowledged_at ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    pushEligible: row.push_eligible === 1,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
  };
}

export function listAttentionItems(sql: SqlExecutorLike, includeResolved = false, limit = 100): AttentionItem[] {
  const bounded = Math.max(1, Math.min(200, Math.trunc(limit || 100)));
  const where = includeResolved ? "" : "WHERE status != 'resolved'";
  return sql
    .exec<AttentionRow>(
      `SELECT id, dedupe_key, kind, severity, status, title, message, entity_type, entity_id,
              planned_block_id, occurrence_key, due_at, first_seen_at, last_seen_at,
              snoozed_until, acknowledged_at, resolved_at, push_eligible, payload
       FROM attention_items ${where}
       ORDER BY CASE severity WHEN 'critical' THEN 3 WHEN 'urgent' THEN 2 WHEN 'warning' THEN 1 ELSE 0 END DESC,
                COALESCE(due_at, last_seen_at) ASC, id ASC
       LIMIT ?`,
      bounded,
    )
    .toArray()
    .map(rowToAttention);
}

function readTaskRows(sql: SqlExecutorLike): Task[] {
  return sql
    .exec<EntityRow>("SELECT entity_type, id, payload, updated_at FROM entities WHERE entity_type = 'task' ORDER BY id")
    .toArray()
    .map((row) => JSON.parse(row.payload) as Task);
}

function readEventRows(sql: SqlExecutorLike): Event[] {
  return sql
    .exec<EntityRow>("SELECT entity_type, id, payload, updated_at FROM entities WHERE entity_type = 'event' ORDER BY id")
    .toArray()
    .map((row) => JSON.parse(row.payload) as Event);
}

function readProjects(sql: SqlExecutorLike): Project[] {
  return sql
    .exec<EntityRow>("SELECT entity_type, id, payload, updated_at FROM entities WHERE entity_type = 'project' ORDER BY id")
    .toArray()
    .map((row) => JSON.parse(row.payload) as Project);
}

function readRelationships(sql: SqlExecutorLike): EntityRelationship[] {
  return sql
    .exec<RelationshipRow>(
      `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at
       FROM relationships ORDER BY id`,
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
}

function readExecutions(sql: SqlExecutorLike): ExecutionRecord[] {
  return sql
    .exec<ExecutionRow>(
      `SELECT id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
              status, actual_minutes, metrics, recorded_at, source
       FROM execution_history ORDER BY recorded_at, id`,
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
      metrics: row.metrics ? (JSON.parse(row.metrics) as Record<string, number>) : undefined,
      recordedAt: row.recorded_at,
      source: row.source,
    }));
}

function taskSeverity(task: Task, millisecondsUntilDue: number): AttentionSeverity {
  if (millisecondsUntilDue <= 2 * 60 * 60 * 1000 && task.priority === "high") return "critical";
  if (millisecondsUntilDue <= 6 * 60 * 60 * 1000) return "urgent";
  return "warning";
}

function taskTitle(task: Task): string {
  return task.title.trim() || "Untitled task";
}

function blockIdentity(block: PlannedBlock): string {
  return `${block.entityType}:${block.entityId}:${block.id}`;
}

function pushCandidate(candidates: Map<string, Candidate>, candidate: Candidate): void {
  candidates.set(candidate.dedupeKey, candidate);
}

function isTerminalForBlock(records: ExecutionRecord[], blockId: string): boolean {
  return records.some((record) => record.plannedBlockId === blockId && TERMINAL_EXECUTION.has(record.status));
}

function isStartedForBlock(records: ExecutionRecord[], blockId: string): boolean {
  return records.some((record) => record.plannedBlockId === blockId && record.status === "started");
}

function preparationCategory(event: Event): boolean {
  return PREPARATION_CATEGORIES.has(event.category.trim().toLowerCase());
}

function buildCandidates(sql: SqlExecutorLike, at: string): { candidates: Candidate[]; nextThresholds: number[]; planningRevision: number } {
  const now = Date.parse(at);
  const tasks = readTaskRows(sql);
  const events = readEventRows(sql);
  const projects = readProjects(sql);
  const relationships = readRelationships(sql);
  const executions = readExecutions(sql);
  const active = readActivePlan(sql);
  const planning = planningStatusView(sql);
  const candidates = new Map<string, Candidate>();
  const thresholds: number[] = [];

  for (const task of tasks) {
    if (task.completed) continue;
    const due = validTime(task.due);
    if (due !== null) {
      for (const delta of [24, 6, 2, 0]) {
        const threshold = due - delta * 60 * 60 * 1000;
        if (threshold > now) thresholds.push(threshold);
      }
      if (due < now) {
        const overdueMs = now - due;
        const severity: AttentionSeverity = task.priority === "high" || overdueMs >= 24 * 60 * 60 * 1000 ? "critical" : "urgent";
        pushCandidate(candidates, {
          dedupeKey: `overdue_work:task:${task.id}:${task.due}`,
          kind: "overdue_work",
          severity,
          title: `Overdue: ${taskTitle(task)}`,
          message: `This task was due ${task.due}.`,
          entityType: "task",
          entityId: task.id,
          dueAt: task.due,
          pushEligible: true,
          payload: { priority: task.priority },
        });
      } else if (due - now <= 24 * 60 * 60 * 1000) {
        const severity = taskSeverity(task, due - now);
        pushCandidate(candidates, {
          dedupeKey: `upcoming_deadline:task:${task.id}:${task.due}`,
          kind: "upcoming_deadline",
          severity,
          title: `Due soon: ${taskTitle(task)}`,
          message: `This task is due ${task.due}.`,
          entityType: "task",
          entityId: task.id,
          dueAt: task.due,
          pushEligible: ATTENTION_SEVERITY_RANK[severity] >= ATTENTION_SEVERITY_RANK.urgent,
          payload: { priority: task.priority },
        });
      }
    }
  }

  const sortedEvents = events
    .filter((event) => validTime(event.end) !== null && validTime(event.end)! >= now)
    .sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  for (const event of sortedEvents) {
    const start = validTime(event.start);
    if (start === null || start < now) continue;
    if (preparationCategory(event)) {
      for (const delta of [12, 2, 0]) {
        const threshold = start - delta * 60 * 60 * 1000;
        if (threshold > now) thresholds.push(threshold);
      }
      if (start - now <= 12 * 60 * 60 * 1000) {
        const severity: AttentionSeverity = start - now <= 2 * 60 * 60 * 1000 ? "urgent" : "warning";
        pushCandidate(candidates, {
          dedupeKey: `preparation_needed:event:${event.id}:${event.start}`,
          kind: "preparation_needed",
          severity,
          title: `Prepare for ${event.title || "upcoming event"}`,
          message: `Your ${event.category || "event"} starts at ${event.start}.`,
          entityType: "event",
          entityId: event.id,
          dueAt: event.start,
          pushEligible: severity === "urgent",
          payload: { category: event.category },
        });
      }
    }
  }

  for (let i = 0; i < sortedEvents.length; i += 1) {
    const left = sortedEvents[i]!;
    const leftStart = validTime(left.start)!;
    const leftEnd = validTime(left.end)!;
    for (let j = i + 1; j < sortedEvents.length; j += 1) {
      const right = sortedEvents[j]!;
      const rightStart = validTime(right.start)!;
      if (rightStart >= leftEnd) break;
      const rightEnd = validTime(right.end)!;
      if (leftStart < rightEnd && rightStart < leftEnd) {
        const first = [left.id, right.id].sort();
        const severity: AttentionSeverity = Math.min(leftStart, rightStart) - now <= 2 * 60 * 60 * 1000 ? "critical" : "urgent";
        pushCandidate(candidates, {
          dedupeKey: `schedule_conflict:${first[0]}:${first[1]}:${left.start}:${right.start}`,
          kind: "schedule_conflict",
          severity,
          title: "Schedule conflict",
          message: `${left.title || "Event"} overlaps ${right.title || "another event"}.`,
          entityType: "event",
          entityId: left.id,
          dueAt: left.start < right.start ? left.start : right.start,
          pushEligible: true,
          payload: { eventIds: first },
        });
      }
    }
  }

  const plannedTaskIds = new Set(active?.blocks.filter((block) => block.state === "planned").map((block) => block.entityId) ?? []);
  const unscheduledByEntity = new Map(planning.lastChange?.unscheduled.map((item) => [item.entityId, item]) ?? []);
  for (const task of tasks) {
    if (task.completed || task.priority !== "high" || plannedTaskIds.has(task.id)) continue;
    const unscheduled = unscheduledByEntity.get(task.id);
    if (!unscheduled) continue;
    const due = validTime(task.due);
    const severity: AttentionSeverity = due !== null && due - now <= 24 * 60 * 60 * 1000 ? "urgent" : "warning";
    pushCandidate(candidates, {
      dedupeKey: `unscheduled_high_priority:task:${task.id}:${task.due ?? "none"}`,
      kind: "unscheduled_high_priority",
      severity,
      title: `High-priority work is unscheduled: ${taskTitle(task)}`,
      message: unscheduled.message,
      entityType: "task",
      entityId: task.id,
      dueAt: task.due,
      pushEligible: severity === "urgent",
      payload: { reasonCode: unscheduled.code },
    });
  }

  if (planning.lastChange && planning.lastChange.publishedRevision > 0 && planning.lastChange.changes.length > 0) {
    const important = planning.lastChange.changes.some((change) => change.kind === "became_unscheduled");
    pushCandidate(candidates, {
      dedupeKey: `plan_changed:${planning.lastChange.publishedRevision}`,
      kind: "plan_changed",
      severity: important ? "warning" : "info",
      title: "Your plan changed",
      message: `${planning.lastChange.changes.length} planned item${planning.lastChange.changes.length === 1 ? "" : "s"} changed.`,
      pushEligible: false,
      payload: {
        publishedRevision: planning.lastChange.publishedRevision,
        triggerCodes: planning.lastChange.triggerCodes,
        changes: planning.lastChange.changes,
      },
    });
  }

  if (active) {
    const tasksById = new Map(tasks.map((task) => [task.id, task]));
    for (const block of active.blocks.filter((value) => value.state === "planned")) {
      const start = validTime(block.start);
      const end = validTime(block.end);
      if (start === null || end === null) continue;
      for (const threshold of [start - 30 * 60 * 1000, start - 15 * 60 * 1000, start, start + 10 * 60 * 1000, end]) {
        if (threshold > now) thresholds.push(threshold);
      }
      if (isTerminalForBlock(executions, block.id) || isStartedForBlock(executions, block.id)) continue;
      const task = block.entityType === "task" ? tasksById.get(block.entityId) : undefined;
      if (end < now && now - end <= 12 * 60 * 60 * 1000) {
        const severity: AttentionSeverity = task?.priority === "high" ? "urgent" : "warning";
        pushCandidate(candidates, {
          dedupeKey: `missed_block:${block.id}`,
          kind: "missed_block",
          severity,
          title: "Planned block was missed",
          message: `${task?.title ?? block.entityId} ended at ${block.end} without a recorded execution result.`,
          entityType: block.entityType,
          entityId: block.entityId,
          plannedBlockId: block.id,
          dueAt: block.end,
          pushEligible: severity === "urgent",
          payload: { blockIdentity: blockIdentity(block) },
        });
      } else if (end >= now && start - now <= 30 * 60 * 1000) {
        const late = now >= start + 10 * 60 * 1000;
        const severity: AttentionSeverity = late && task?.priority === "high" ? "urgent" : "warning";
        pushCandidate(candidates, {
          dedupeKey: `at_risk_block:${block.id}`,
          kind: "at_risk_block",
          severity,
          title: late ? "Planned work has not started" : "Planned work is coming up",
          message: `${task?.title ?? block.entityId} is planned from ${block.start} to ${block.end}.`,
          entityType: block.entityType,
          entityId: block.entityId,
          plannedBlockId: block.id,
          dueAt: block.start,
          pushEligible: severity === "urgent",
          payload: { late },
        });
      }
    }
  }

  const followUpTaskIds = new Set<string>();
  for (const relationship of relationships) {
    const role = relationship.role?.trim().toLowerCase().replace(/-/g, "_");
    if (role !== "follow_up" && role !== "important_follow_up") continue;
    if (relationship.from.entityType === "task") followUpTaskIds.add(relationship.from.entityId);
    if (relationship.to.entityType === "task") followUpTaskIds.add(relationship.to.entityId);
  }
  for (const task of tasks) {
    if (task.completed || task.priority !== "high" || !followUpTaskIds.has(task.id)) continue;
    const due = validTime(task.due);
    if (due !== null && due - now > 72 * 60 * 60 * 1000) continue;
    const severity: AttentionSeverity = due !== null && due - now <= 24 * 60 * 60 * 1000 ? "urgent" : "warning";
    pushCandidate(candidates, {
      dedupeKey: `important_follow_up:task:${task.id}:${task.due ?? "none"}`,
      kind: "important_follow_up",
      severity,
      title: `Important follow-up: ${taskTitle(task)}`,
      message: task.due ? `Follow up by ${task.due}.` : "This high-priority follow-up still needs attention.",
      entityType: "task",
      entityId: task.id,
      dueAt: task.due,
      pushEligible: severity === "urgent",
      payload: {},
    });
  }

  for (const project of projects) {
    if (project.status !== "blocked" || project.priority !== "critical") continue;
    const target = validTime(project.targetDate);
    if (target !== null && target - now > 7 * 24 * 60 * 60 * 1000) continue;
    pushCandidate(candidates, {
      dedupeKey: `important_follow_up:project:${project.id}:${project.targetDate ?? "none"}`,
      kind: "important_follow_up",
      severity: "urgent",
      title: `Blocked critical project: ${project.title || "Untitled project"}`,
      message: project.targetDate ? `Resolve the blocker before ${project.targetDate}.` : "This critical project is blocked and needs follow-up.",
      entityType: "project",
      entityId: project.id,
      dueAt: project.targetDate,
      pushEligible: true,
      payload: { projectStatus: project.status },
    });
  }

  return { candidates: [...candidates.values()].sort((a, b) => a.dedupeKey.localeCompare(b.dedupeKey)), nextThresholds: thresholds, planningRevision: planning.publishedRevision };
}

function existingByDedupe(sql: SqlExecutorLike): Map<string, AttentionItem> {
  return new Map(listAttentionItems(sql, true, 200).map((item) => [item.dedupeKey, item]));
}

function insertOrUpdateCandidate(sql: SqlExecutorLike, candidate: Candidate, existing: AttentionItem | undefined, at: string): void {
  const severityIncreased = existing ? ATTENTION_SEVERITY_RANK[candidate.severity] > ATTENTION_SEVERITY_RANK[existing.severity] : false;
  let status: AttentionItem["status"] = existing?.status ?? "active";
  let snoozedUntil = existing?.snoozedUntil;
  let acknowledgedAt = existing?.acknowledgedAt;
  if (status === "resolved" || (status === "acknowledged" && severityIncreased)) {
    status = "active";
    snoozedUntil = undefined;
    acknowledgedAt = undefined;
  }
  if (status === "snoozed" && snoozedUntil && Date.parse(snoozedUntil) <= Date.parse(at)) {
    status = "active";
    snoozedUntil = undefined;
  }
  const id = existing?.id ?? crypto.randomUUID();
  sql.exec(
    `INSERT INTO attention_items
       (id, dedupe_key, kind, severity, status, title, message, entity_type, entity_id,
        planned_block_id, occurrence_key, due_at, first_seen_at, last_seen_at, snoozed_until,
        acknowledged_at, resolved_at, push_eligible, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
     ON CONFLICT (dedupe_key) DO UPDATE SET
       kind = excluded.kind,
       severity = excluded.severity,
       status = excluded.status,
       title = excluded.title,
       message = excluded.message,
       entity_type = excluded.entity_type,
       entity_id = excluded.entity_id,
       planned_block_id = excluded.planned_block_id,
       occurrence_key = excluded.occurrence_key,
       due_at = excluded.due_at,
       last_seen_at = excluded.last_seen_at,
       snoozed_until = excluded.snoozed_until,
       acknowledged_at = excluded.acknowledged_at,
       resolved_at = NULL,
       push_eligible = excluded.push_eligible,
       payload = excluded.payload`,
    id,
    candidate.dedupeKey,
    candidate.kind,
    candidate.severity,
    status,
    candidate.title,
    candidate.message,
    candidate.entityType ?? null,
    candidate.entityId ?? null,
    candidate.plannedBlockId ?? null,
    candidate.occurrenceKey ?? null,
    candidate.dueAt ?? null,
    existing?.firstSeenAt ?? at,
    at,
    snoozedUntil ?? null,
    acknowledgedAt ?? null,
    candidate.pushEligible ? 1 : 0,
    JSON.stringify(candidate.payload ?? {}),
  );
}

function resolveAbsent(sql: SqlExecutorLike, activeKeys: Set<string>, at: string): void {
  for (const item of listAttentionItems(sql, false, 200)) {
    if (activeKeys.has(item.dedupeKey)) continue;
    sql.exec(
      `UPDATE attention_items SET status = 'resolved', resolved_at = ?, last_seen_at = ? WHERE id = ? AND status != 'resolved'`,
      at,
      at,
      item.id,
    );
  }
}

function timezoneParts(at: string, timezone: string): { date: string; minute: number } {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(new Date(at));
  const map = new Map(parts.map((part) => [part.type, part.value]));
  const hour = Number(map.get("hour") ?? "0");
  const minute = Number(map.get("minute") ?? "0");
  return {
    date: `${map.get("year")}-${map.get("month")}-${map.get("day")}`,
    minute: hour * 60 + minute,
  };
}

function clockMinute(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour! * 60 + minute!;
}

export function isQuietHours(at: string, timezone: string, preferences: AttentionPreferences): boolean {
  const minute = timezoneParts(at, timezone).minute;
  const start = clockMinute(preferences.quietHours.start);
  const end = clockMinute(preferences.quietHours.end);
  if (start === end) return false;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

function nextQuietEnd(at: string, timezone: string, preferences: AttentionPreferences): string | undefined {
  if (!isQuietHours(at, timezone, preferences)) return undefined;
  const start = Date.parse(at);
  for (let step = 1; step <= 24 * 60 + 1; step += 1) {
    const candidate = asIso(start + step * 60_000);
    if (!isQuietHours(candidate, timezone, preferences)) return candidate;
  }
  return undefined;
}

function resetPushBudgetIfNeeded(control: AttentionControlState, at: string, timezone: string): void {
  const date = timezoneParts(at, timezone).date;
  if (control.pushBudgetDate !== date) {
    control.pushBudgetDate = date;
    control.pushBudgetCount = 0;
  }
}

function activeSubscriptions(sql: SqlExecutorLike): PushSubscriptionRecord[] {
  return sql
    .exec<SubscriptionRow>(
      `SELECT id, endpoint, p256dh, auth, expiration_time, created_at, updated_at, disabled_at,
              failure_count, last_success_at
       FROM attention_subscriptions
       WHERE disabled_at IS NULL
       ORDER BY created_at, id`,
    )
    .toArray()
    .map((row) => ({
      id: row.id,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      expirationTime: row.expiration_time ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      disabledAt: row.disabled_at ?? undefined,
      failureCount: row.failure_count,
      lastSuccessAt: row.last_success_at ?? undefined,
    }));
}

function alreadyHasPush(sql: SqlExecutorLike, attentionId: string): boolean {
  return (
    sql
      .exec<PushCountRow>("SELECT COUNT(*) AS count FROM attention_push_deliveries WHERE attention_id = ?", attentionId)
      .one().count > 0
  );
}

export function reserveEligiblePushDeliveries(sql: SqlExecutorLike, at: string): { reservedAttentionIds: string[]; nextWakeupAt?: string } {
  const preferences = readAttentionPreferences(sql);
  const planningPreferences = readPlanningPreferences(sql);
  const control = readAttentionControl(sql);
  resetPushBudgetIfNeeded(control, at, planningPreferences.timezone);
  if (!preferences.pushEnabled) {
    writeAttentionControl(sql, control, at);
    return { reservedAttentionIds: [] };
  }
  if (isQuietHours(at, planningPreferences.timezone, preferences)) {
    const wake = nextQuietEnd(at, planningPreferences.timezone, preferences);
    if (wake && (!control.nextEvaluationAt || Date.parse(wake) < Date.parse(control.nextEvaluationAt))) {
      control.nextEvaluationAt = wake;
    }
    writeAttentionControl(sql, control, at);
    return { reservedAttentionIds: [], nextWakeupAt: wake };
  }

  const subscriptions = activeSubscriptions(sql);
  if (subscriptions.length === 0) {
    writeAttentionControl(sql, control, at);
    return { reservedAttentionIds: [] };
  }
  const items = listAttentionItems(sql, false, 200)
    .filter((item) => item.status === "active" && item.pushEligible)
    .filter((item) => preferences.kindEnabled[item.kind] !== false)
    .filter((item) => ATTENTION_SEVERITY_RANK[item.severity] >= ATTENTION_SEVERITY_RANK[preferences.minimumPushSeverity])
    .filter((item) => !alreadyHasPush(sql, item.id));

  const reserved: string[] = [];
  for (const item of items) {
    if (control.pushBudgetCount >= preferences.dailyPushBudget) break;
    control.pushBudgetCount += 1;
    reserved.push(item.id);
    for (const subscription of subscriptions) {
      const idempotencyKey = `${item.id}:${subscription.id}`;
      sql.exec(
        `INSERT OR IGNORE INTO attention_push_deliveries
         (id, attention_id, subscription_id, idempotency_key, status, attempt, next_attempt_at,
          response_status, error_code, created_at, updated_at, sent_at)
         VALUES (?, ?, ?, ?, 'pending', 0, ?, NULL, NULL, ?, ?, NULL)`,
        crypto.randomUUID(),
        item.id,
        subscription.id,
        idempotencyKey,
        at,
        at,
        at,
      );
    }
  }
  writeAttentionControl(sql, control, at);
  return { reservedAttentionIds: reserved };
}

export interface AttentionEvaluationResult {
  evaluated: boolean;
  active: AttentionItem[];
  nextEvaluationAt?: string;
  reservedPushAttentionIds: string[];
}

export function evaluateAttention(sql: SqlExecutorLike, at: string, force = false): AttentionEvaluationResult {
  const control = readAttentionControl(sql);
  const now = Date.parse(at);
  const pendingDue = control.pending ? Date.parse(control.pending.notBefore) <= now : false;
  const thresholdDue = control.nextEvaluationAt ? Date.parse(control.nextEvaluationAt) <= now : false;
  const planningRevision = planningStatusView(sql).publishedRevision;
  const planRevisionChanged = planningRevision !== control.lastPlanningRevision;
  if (!force && !pendingDue && !thresholdDue && !planRevisionChanged) {
    return { evaluated: false, active: listAttentionItems(sql), nextEvaluationAt: control.nextEvaluationAt, reservedPushAttentionIds: [] };
  }

  const built = buildCandidates(sql, at);
  const existing = existingByDedupe(sql);
  const activeKeys = new Set<string>();
  for (const candidate of built.candidates) {
    activeKeys.add(candidate.dedupeKey);
    insertOrUpdateCandidate(sql, candidate, existing.get(candidate.dedupeKey), at);
  }
  resolveAbsent(sql, activeKeys, at);

  const snoozes = listAttentionItems(sql, false, 200)
    .filter((item) => item.status === "snoozed" && item.snoozedUntil)
    .map((item) => Date.parse(item.snoozedUntil!))
    .filter((value) => value > now);
  const future = [...built.nextThresholds, ...snoozes].filter((value) => value > now).sort((a, b) => a - b);
  control.status = "idle";
  control.pending = undefined;
  control.lastEvaluatedAt = at;
  control.nextEvaluationAt = future.length > 0 ? asIso(future[0]!) : undefined;
  control.lastPlanningRevision = built.planningRevision;
  control.lastError = undefined;
  writeAttentionControl(sql, control, at);

  const push = reserveEligiblePushDeliveries(sql, at);
  return {
    evaluated: true,
    active: listAttentionItems(sql),
    nextEvaluationAt: push.nextWakeupAt ?? readAttentionControl(sql).nextEvaluationAt,
    reservedPushAttentionIds: push.reservedAttentionIds,
  };
}

export function acknowledgeAttention(sql: SqlExecutorLike, itemId: string, at: string): AttentionItem {
  const item = listAttentionItems(sql, true, 200).find((value) => value.id === itemId);
  if (!item) throw new RangeError("Attention item was not found");
  if (item.status === "resolved") return item;
  sql.exec(
    `UPDATE attention_items SET status = 'acknowledged', acknowledged_at = ?, snoozed_until = NULL, last_seen_at = ? WHERE id = ?`,
    at,
    at,
    itemId,
  );
  return listAttentionItems(sql, true, 200).find((value) => value.id === itemId)!;
}

export function snoozeAttention(sql: SqlExecutorLike, itemId: string, until: string, at: string): AttentionItem {
  const item = listAttentionItems(sql, true, 200).find((value) => value.id === itemId);
  if (!item) throw new RangeError("Attention item was not found");
  const untilMs = Date.parse(until);
  const now = Date.parse(at);
  if (!Number.isFinite(untilMs) || untilMs <= now || untilMs > now + 7 * 24 * 60 * 60 * 1000) {
    throw new RangeError("Snooze must be within the next 7 days");
  }
  if (item.status === "resolved") return item;
  sql.exec(
    `UPDATE attention_items SET status = 'snoozed', snoozed_until = ?, acknowledged_at = NULL, last_seen_at = ? WHERE id = ?`,
    until,
    at,
    itemId,
  );
  const control = readAttentionControl(sql);
  if (!control.nextEvaluationAt || untilMs < Date.parse(control.nextEvaluationAt)) control.nextEvaluationAt = until;
  writeAttentionControl(sql, control, at);
  return listAttentionItems(sql, true, 200).find((value) => value.id === itemId)!;
}

export function upsertPushSubscription(
  sql: SqlExecutorLike,
  input: { endpoint: string; p256dh: string; auth: string; expirationTime?: string },
  at: string,
): PushSubscriptionRecord {
  let endpoint: URL;
  try {
    endpoint = new URL(input.endpoint);
  } catch {
    throw new RangeError("Push subscription endpoint is invalid");
  }
  if (endpoint.protocol !== "https:" || !input.p256dh || !input.auth) throw new RangeError("Push subscription is invalid");
  const existing = sql
    .exec<SubscriptionRow>(
      `SELECT id, endpoint, p256dh, auth, expiration_time, created_at, updated_at, disabled_at,
              failure_count, last_success_at FROM attention_subscriptions WHERE endpoint = ? LIMIT 1`,
      input.endpoint,
    )
    .toArray()[0];
  const id = existing?.id ?? crypto.randomUUID();
  sql.exec(
    `INSERT INTO attention_subscriptions
     (id, endpoint, p256dh, auth, expiration_time, created_at, updated_at, disabled_at, failure_count, last_success_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
     ON CONFLICT (endpoint) DO UPDATE SET
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       expiration_time = excluded.expiration_time,
       updated_at = excluded.updated_at,
       disabled_at = NULL,
       failure_count = 0`,
    id,
    input.endpoint,
    input.p256dh,
    input.auth,
    input.expirationTime ?? null,
    existing?.created_at ?? at,
    at,
    existing?.last_success_at ?? null,
  );
  return listPushSubscriptions(sql).find((value) => value.id === id)!;
}

export function listPushSubscriptions(sql: SqlExecutorLike): PushSubscriptionRecord[] {
  return sql
    .exec<SubscriptionRow>(
      `SELECT id, endpoint, p256dh, auth, expiration_time, created_at, updated_at, disabled_at,
              failure_count, last_success_at FROM attention_subscriptions ORDER BY created_at, id`,
    )
    .toArray()
    .map((row) => ({
      id: row.id,
      endpoint: row.endpoint,
      p256dh: row.p256dh,
      auth: row.auth,
      expirationTime: row.expiration_time ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      disabledAt: row.disabled_at ?? undefined,
      failureCount: row.failure_count,
      lastSuccessAt: row.last_success_at ?? undefined,
    }));
}

export function removePushSubscription(sql: SqlExecutorLike, subscriptionId: string, at: string): void {
  sql.exec("UPDATE attention_subscriptions SET disabled_at = ?, updated_at = ? WHERE id = ?", at, at, subscriptionId);
}

export function nextAttentionWakeupAt(sql: SqlExecutorLike): string | undefined {
  const control = readAttentionControl(sql);
  const values: string[] = [];
  if (control.pending?.notBefore) values.push(control.pending.notBefore);
  if (control.nextEvaluationAt) values.push(control.nextEvaluationAt);
  const delivery = sql
    .exec<{ next_attempt_at: string }>(
      `SELECT next_attempt_at FROM attention_push_deliveries
       WHERE status IN ('pending', 'retry') AND next_attempt_at IS NOT NULL
       ORDER BY next_attempt_at ASC LIMIT 1`,
    )
    .toArray()[0];
  if (delivery?.next_attempt_at) values.push(delivery.next_attempt_at);
  return values.sort()[0];
}
