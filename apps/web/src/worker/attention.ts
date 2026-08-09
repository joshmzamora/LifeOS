import type { EntityRelationship, Event, PlannedBlock, Task } from "@lifeos/core";
import { readPlanningControl } from "./automatic-replanning";
import type { SchedulerStorage } from "./plan-orchestration";
import type { SqlExecutorLike } from "./schema";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

export const ATTENTION_PREFERENCES_NAMESPACE = "attention_preferences";
export const ATTENTION_CONTROL_NAMESPACE = "attention_control";
export const ATTENTION_EVALUATION_DEBOUNCE_MS = 2_000;
export const PUSH_RETRY_DELAYS_MS = [30_000, 120_000, 600_000] as const;

export type AttentionKind =
  | "upcoming_deadline"
  | "overdue_work"
  | "preparation_needed"
  | "schedule_conflict"
  | "unscheduled_high_priority"
  | "plan_changed"
  | "missed_block"
  | "at_risk_block"
  | "important_follow_up";

export type AttentionSeverity = "info" | "warning" | "critical";
export type AttentionStatus = "active" | "snoozed" | "acknowledged" | "resolved";

export interface AttentionItem {
  id: string;
  dedupeKey: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  status: AttentionStatus;
  subjectType?: string;
  subjectId?: string;
  occurrenceKey?: string;
  title: string;
  message: string;
  reasonCodes: string[];
  firstSeenAt: string;
  lastSeenAt: string;
  snoozedUntil?: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  nextTransitionAt?: string;
  pushEligible: boolean;
  payload?: Record<string, unknown>;
}

export interface AttentionPreferences {
  version: 1;
  enabled: boolean;
  pushEnabled: boolean;
  pushMinSeverity: "warning" | "critical";
  dailyPushBudget: number;
  quietHours: {
    start: string;
    end: string;
    allowCritical: boolean;
  };
  defaultSnoozeMinutes: number;
  disabledKinds: AttentionKind[];
}

export interface AttentionControlState {
  version: 1;
  attentionStateVersion: number;
  status: "idle" | "queued";
  notBefore?: string;
  triggerCodes: string[];
  lastEvaluatedAt?: string;
  nextThresholdAt?: string;
  lastPlanRevisionEvaluated: number;
  pushDayKey?: string;
  pushSentCount: number;
}

export interface AttentionEvaluationResult {
  items: AttentionItem[];
  control: AttentionControlState;
  nextWakeAt?: string;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
  createdAt: string;
  updatedAt: string;
  disabledAt?: string;
}

export interface PushDispatch {
  id: string;
  attentionId: string;
  dispatchKey: string;
  status: "queued" | "sending" | "sent" | "cancelled" | "failed";
  severity: AttentionSeverity;
  attemptCount: number;
  nextAttemptAt: string;
  createdAt: string;
  updatedAt: string;
}

interface EntityRow extends Record<string, SqlScalar> {
  entity_type: string;
  id: string;
  payload: string;
  updated_at: string;
}

interface RelationshipRow extends Record<string, SqlScalar> {
  id: string;
  relationship_type: EntityRelationship["type"];
  from_type: string;
  from_id: string;
  to_type: string;
  to_id: string;
  role: string | null;
  created_at: string;
}

interface PlanRow extends Record<string, SqlScalar> {
  id: string;
  window_start: string;
  window_end: string;
  generated_at: string;
  status: string;
}

interface BlockRow extends Record<string, SqlScalar> {
  id: string;
  plan_id: string;
  entity_type: PlannedBlock["entityType"];
  entity_id: string;
  start_at: string;
  end_at: string;
  reason: string | null;
  state: PlannedBlock["state"];
}

interface ExecutionRow extends Record<string, SqlScalar> {
  planned_block_id: string | null;
  status: string;
  recorded_at: string;
}

interface StateRow extends Record<string, SqlScalar> {
  payload: string;
}

interface AttentionRow extends Record<string, SqlScalar> {
  id: string;
  dedupe_key: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  status: AttentionStatus;
  subject_type: string | null;
  subject_id: string | null;
  occurrence_key: string | null;
  title: string;
  message: string;
  reason_codes: string;
  first_seen_at: string;
  last_seen_at: string;
  snoozed_until: string | null;
  acknowledged_at: string | null;
  resolved_at: string | null;
  next_transition_at: string | null;
  push_eligible: number;
  payload: string | null;
}

interface SubscriptionRow extends Record<string, SqlScalar> {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string | null;
  created_at: string;
  updated_at: string;
  disabled_at: string | null;
}

interface DispatchRow extends Record<string, SqlScalar> {
  id: string;
  attention_id: string;
  dispatch_key: string;
  status: PushDispatch["status"];
  severity: AttentionSeverity;
  attempt_count: number;
  next_attempt_at: string;
  created_at: string;
  updated_at: string;
}

interface CountRow extends Record<string, SqlScalar> {
  count: number;
}

interface Candidate {
  dedupeKey: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  subjectType?: string;
  subjectId?: string;
  occurrenceKey?: string;
  title: string;
  message: string;
  reasonCodes: string[];
  nextTransitionAt?: string;
  pushEligible: boolean;
  payload?: Record<string, unknown>;
}

const SEVERITY_RANK: Record<AttentionSeverity, number> = { info: 0, warning: 1, critical: 2 };
const DEFAULT_PREFERENCES: AttentionPreferences = {
  version: 1,
  enabled: true,
  pushEnabled: false,
  pushMinSeverity: "warning",
  dailyPushBudget: 4,
  quietHours: { start: "22:00", end: "07:00", allowCritical: false },
  defaultSnoozeMinutes: 60,
  disabledKinds: [],
};
const DEFAULT_CONTROL: AttentionControlState = {
  version: 1,
  attentionStateVersion: 0,
  status: "idle",
  triggerCodes: [],
  lastPlanRevisionEvaluated: 0,
  pushSentCount: 0,
};

function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

function parseIso(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new RangeError("Attention timestamp is invalid");
  return parsed;
}

function readState<T>(sql: SqlExecutorLike, namespace: string): T | null {
  const row = sql.exec<StateRow>("SELECT payload FROM system_state WHERE namespace = ? LIMIT 1", namespace).toArray()[0];
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}

function writeState(sql: SqlExecutorLike, namespace: string, value: unknown, at: string): void {
  sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (namespace) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    namespace,
    JSON.stringify(value),
    at,
  );
}

function validClock(value: unknown, fallback: string): string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
}

export function readAttentionPreferences(sql: SqlExecutorLike): AttentionPreferences {
  const raw = readState<Partial<AttentionPreferences>>(sql, ATTENTION_PREFERENCES_NAMESPACE);
  if (!raw) return { ...DEFAULT_PREFERENCES, quietHours: { ...DEFAULT_PREFERENCES.quietHours }, disabledKinds: [] };
  return {
    version: 1,
    enabled: raw.enabled ?? true,
    pushEnabled: raw.pushEnabled ?? false,
    pushMinSeverity: raw.pushMinSeverity === "critical" ? "critical" : "warning",
    dailyPushBudget: Number.isInteger(raw.dailyPushBudget) ? Math.max(0, Math.min(20, raw.dailyPushBudget!)) : 4,
    quietHours: {
      start: validClock(raw.quietHours?.start, "22:00"),
      end: validClock(raw.quietHours?.end, "07:00"),
      allowCritical: raw.quietHours?.allowCritical ?? false,
    },
    defaultSnoozeMinutes: Number.isInteger(raw.defaultSnoozeMinutes)
      ? Math.max(5, Math.min(24 * 60, raw.defaultSnoozeMinutes!))
      : 60,
    disabledKinds: Array.isArray(raw.disabledKinds)
      ? sortedUnique(raw.disabledKinds.filter((value): value is AttentionKind => ATTENTION_KINDS.includes(value as AttentionKind))) as AttentionKind[]
      : [],
  };
}

export const ATTENTION_KINDS: AttentionKind[] = [
  "upcoming_deadline",
  "overdue_work",
  "preparation_needed",
  "schedule_conflict",
  "unscheduled_high_priority",
  "plan_changed",
  "missed_block",
  "at_risk_block",
  "important_follow_up",
];

export function updateAttentionPreferences(
  sql: SqlExecutorLike,
  patch: Partial<Omit<AttentionPreferences, "version">>,
  at: string,
): AttentionPreferences {
  const current = readAttentionPreferences(sql);
  const next = readAttentionPreferencesFromValue({
    ...current,
    ...patch,
    quietHours: patch.quietHours ? { ...current.quietHours, ...patch.quietHours } : current.quietHours,
  });
  writeState(sql, ATTENTION_PREFERENCES_NAMESPACE, next, at);
  return next;
}

function readAttentionPreferencesFromValue(value: Partial<AttentionPreferences>): AttentionPreferences {
  const holder = {
    exec: <T extends Record<string, SqlScalar>>() => ({
      toArray: () => [{ payload: JSON.stringify(value) }] as unknown as T[],
      one: () => ({ payload: JSON.stringify(value) }) as unknown as T,
    }),
  } satisfies SqlExecutorLike;
  return readAttentionPreferences(holder);
}

export function readAttentionControl(sql: SqlExecutorLike): AttentionControlState {
  const raw = readState<Partial<AttentionControlState>>(sql, ATTENTION_CONTROL_NAMESPACE);
  if (!raw) return { ...DEFAULT_CONTROL, triggerCodes: [] };
  return {
    version: 1,
    attentionStateVersion: Number.isInteger(raw.attentionStateVersion) ? raw.attentionStateVersion! : 0,
    status: raw.status === "queued" ? "queued" : "idle",
    notBefore: raw.notBefore,
    triggerCodes: Array.isArray(raw.triggerCodes) ? sortedUnique(raw.triggerCodes) : [],
    lastEvaluatedAt: raw.lastEvaluatedAt,
    nextThresholdAt: raw.nextThresholdAt,
    lastPlanRevisionEvaluated: Number.isInteger(raw.lastPlanRevisionEvaluated) ? raw.lastPlanRevisionEvaluated! : 0,
    pushDayKey: raw.pushDayKey,
    pushSentCount: Number.isInteger(raw.pushSentCount) ? raw.pushSentCount! : 0,
  };
}

export function writeAttentionControl(sql: SqlExecutorLike, control: AttentionControlState, at: string): void {
  writeState(sql, ATTENTION_CONTROL_NAMESPACE, control, at);
}

export function enqueueAttentionEvaluation(sql: SqlExecutorLike, triggerCode: string, at: string, immediate = false): AttentionControlState {
  const current = readAttentionControl(sql);
  const atMs = parseIso(at);
  const existingNotBefore = current.notBefore ? parseIso(current.notBefore) : Number.POSITIVE_INFINITY;
  const requested = immediate ? atMs : atMs + ATTENTION_EVALUATION_DEBOUNCE_MS;
  const next: AttentionControlState = {
    ...current,
    attentionStateVersion: current.attentionStateVersion + 1,
    status: "queued",
    notBefore: new Date(Math.min(existingNotBefore, requested)).toISOString(),
    triggerCodes: sortedUnique([...current.triggerCodes, triggerCode]),
  };
  writeAttentionControl(sql, next, at);
  return next;
}

function rowToAttention(row: AttentionRow): AttentionItem {
  return {
    id: row.id,
    dedupeKey: row.dedupe_key,
    kind: row.kind,
    severity: row.severity,
    status: row.status,
    subjectType: row.subject_type ?? undefined,
    subjectId: row.subject_id ?? undefined,
    occurrenceKey: row.occurrence_key ?? undefined,
    title: row.title,
    message: row.message,
    reasonCodes: JSON.parse(row.reason_codes) as string[],
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    snoozedUntil: row.snoozed_until ?? undefined,
    acknowledgedAt: row.acknowledged_at ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    nextTransitionAt: row.next_transition_at ?? undefined,
    pushEligible: row.push_eligible === 1,
    payload: row.payload ? (JSON.parse(row.payload) as Record<string, unknown>) : undefined,
  };
}

export function readAttentionItems(sql: SqlExecutorLike, includeResolved = false, limit = 100): AttentionItem[] {
  const bounded = Math.max(1, Math.min(200, Math.floor(limit)));
  const where = includeResolved ? "" : "WHERE status != 'resolved'";
  return sql
    .exec<AttentionRow>(
      `SELECT id, dedupe_key, kind, severity, status, subject_type, subject_id, occurrence_key,
              title, message, reason_codes, first_seen_at, last_seen_at, snoozed_until,
              acknowledged_at, resolved_at, next_transition_at, push_eligible, payload
       FROM attention_items ${where}
       ORDER BY CASE severity WHEN 'critical' THEN 2 WHEN 'warning' THEN 1 ELSE 0 END DESC,
                last_seen_at DESC, dedupe_key ASC LIMIT ?`,
      bounded,
    )
    .toArray()
    .map(rowToAttention);
}

function readTasks(sql: SqlExecutorLike): Task[] {
  return sql
    .exec<EntityRow>("SELECT entity_type, id, payload, updated_at FROM entities WHERE entity_type = 'task' ORDER BY id")
    .toArray()
    .map((row) => JSON.parse(row.payload) as Task);
}

function readEvents(sql: SqlExecutorLike): Event[] {
  return sql
    .exec<EntityRow>("SELECT entity_type, id, payload, updated_at FROM entities WHERE entity_type = 'event' ORDER BY id")
    .toArray()
    .map((row) => JSON.parse(row.payload) as Event);
}

function readRelationships(sql: SqlExecutorLike): RelationshipRow[] {
  return sql
    .exec<RelationshipRow>(
      `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at
       FROM relationships ORDER BY id`,
    )
    .toArray();
}

function activePlan(sql: SqlExecutorLike): { plan: PlanRow; blocks: BlockRow[] } | null {
  const plan = sql
    .exec<PlanRow>(
      `SELECT id, window_start, window_end, generated_at, status FROM plans
       WHERE status = 'active' ORDER BY generated_at DESC, id DESC LIMIT 1`,
    )
    .toArray()[0];
  if (!plan) return null;
  const blocks = sql
    .exec<BlockRow>(
      `SELECT id, plan_id, entity_type, entity_id, start_at, end_at, reason, state
       FROM planned_blocks WHERE plan_id = ? AND state = 'planned' ORDER BY start_at, id`,
      plan.id,
    )
    .toArray();
  return { plan, blocks };
}

function terminalBlockIds(sql: SqlExecutorLike): Set<string> {
  const rows = sql
    .exec<ExecutionRow>(
      `SELECT planned_block_id, status, recorded_at FROM execution_history
       WHERE planned_block_id IS NOT NULL
       AND status IN ('completed', 'partial', 'skipped', 'cancelled')
       ORDER BY recorded_at`,
    )
    .toArray();
  return new Set(rows.map((row) => row.planned_block_id!).filter(Boolean));
}

function startedBlockIds(sql: SqlExecutorLike): Set<string> {
  const rows = sql
    .exec<ExecutionRow>(
      `SELECT planned_block_id, status, recorded_at FROM execution_history
       WHERE planned_block_id IS NOT NULL AND status = 'started' ORDER BY recorded_at`,
    )
    .toArray();
  const terminal = terminalBlockIds(sql);
  return new Set(rows.map((row) => row.planned_block_id!).filter((id) => id && !terminal.has(id)));
}

function taskSeverityUntilDue(ms: number): AttentionSeverity {
  if (ms <= 6 * 60 * 60 * 1000) return "warning";
  return "info";
}

function overdueSeverity(ms: number): AttentionSeverity {
  return ms >= 24 * 60 * 60 * 1000 ? "critical" : "warning";
}

function addNext(values: number[], value: number, nowMs: number): void {
  if (Number.isFinite(value) && value > nowMs) values.push(value);
}

function taskTitle(task: Task): string {
  return task.title || "Task";
}

function candidates(sql: SqlExecutorLike, now: string): { values: Candidate[]; nextThresholdAt?: string } {
  const nowMs = parseIso(now);
  const tasks = readTasks(sql);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const events = readEvents(sql).filter((event) => event.schedulingType === "fixed");
  const relationships = readRelationships(sql);
  const active = activePlan(sql);
  const terminal = terminalBlockIds(sql);
  const started = startedBlockIds(sql);
  const plannedTaskIds = new Set((active?.blocks ?? []).filter((block) => block.entity_type === "task").map((block) => block.entity_id));
  const values: Candidate[] = [];
  const next: number[] = [];

  for (const task of tasks) {
    if (task.completed) continue;
    if (task.due) {
      const dueMs = parseIso(task.due);
      const delta = dueMs - nowMs;
      if (delta < 0) {
        values.push({
          dedupeKey: `overdue_work:task:${task.id}`,
          kind: "overdue_work",
          severity: overdueSeverity(-delta),
          subjectType: "task",
          subjectId: task.id,
          title: `Overdue: ${taskTitle(task)}`,
          message: `${taskTitle(task)} is overdue.`,
          reasonCodes: ["task_overdue"],
          pushEligible: true,
          payload: { due: task.due },
          nextTransitionAt: -delta < 24 * 60 * 60 * 1000 ? new Date(dueMs + 24 * 60 * 60 * 1000).toISOString() : undefined,
        });
        addNext(next, dueMs + 24 * 60 * 60 * 1000, nowMs);
      } else if (delta <= 48 * 60 * 60 * 1000) {
        values.push({
          dedupeKey: `upcoming_deadline:task:${task.id}`,
          kind: "upcoming_deadline",
          severity: taskSeverityUntilDue(delta),
          subjectType: "task",
          subjectId: task.id,
          title: `Due soon: ${taskTitle(task)}`,
          message: `${taskTitle(task)} is due ${task.due}.`,
          reasonCodes: [delta <= 6 * 60 * 60 * 1000 ? "deadline_within_6h" : "deadline_within_48h"],
          pushEligible: true,
          payload: { due: task.due },
          nextTransitionAt: delta > 6 * 60 * 60 * 1000 ? new Date(dueMs - 6 * 60 * 60 * 1000).toISOString() : task.due,
        });
        addNext(next, dueMs - 6 * 60 * 60 * 1000, nowMs);
        addNext(next, dueMs, nowMs);
      } else {
        addNext(next, dueMs - 48 * 60 * 60 * 1000, nowMs);
      }
    }

    if (task.priority === "high" && !plannedTaskIds.has(task.id)) {
      const dueMs = task.due ? parseIso(task.due) : Number.POSITIVE_INFINITY;
      values.push({
        dedupeKey: `unscheduled_high_priority:task:${task.id}`,
        kind: "unscheduled_high_priority",
        severity: dueMs - nowMs <= 24 * 60 * 60 * 1000 ? "critical" : "warning",
        subjectType: "task",
        subjectId: task.id,
        title: `High-priority work is unscheduled`,
        message: `${taskTitle(task)} has no block in the active plan.`,
        reasonCodes: ["high_priority_unscheduled"],
        pushEligible: true,
        payload: { due: task.due },
      });
    }
  }

  const sortedEvents = [...events].sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  for (let i = 0; i < sortedEvents.length; i += 1) {
    const a = sortedEvents[i]!;
    const aStart = parseIso(a.start);
    const aEnd = parseIso(a.end);
    if (aStart > nowMs) {
      addNext(next, aStart - 24 * 60 * 60 * 1000, nowMs);
      addNext(next, aStart, nowMs);
    }
    for (let j = i + 1; j < sortedEvents.length; j += 1) {
      const b = sortedEvents[j]!;
      const bStart = parseIso(b.start);
      if (bStart >= aEnd) break;
      const bEnd = parseIso(b.end);
      if (Math.max(aStart, bStart) < Math.min(aEnd, bEnd) && Math.max(aEnd, bEnd) > nowMs) {
        const ids = [a.id, b.id].sort();
        values.push({
          dedupeKey: `schedule_conflict:event:${ids[0]}:${ids[1]}`,
          kind: "schedule_conflict",
          severity: "critical",
          subjectType: "event",
          subjectId: ids[0],
          title: "Fixed commitments overlap",
          message: `${a.title} overlaps ${b.title}.`,
          reasonCodes: ["fixed_event_overlap"],
          pushEligible: true,
          payload: { eventIds: ids },
          nextTransitionAt: new Date(Math.max(aEnd, bEnd)).toISOString(),
        });
        addNext(next, Math.max(aEnd, bEnd), nowMs);
      }
    }
  }

  for (const relation of relationships) {
    if (relation.role !== "preparation" && relation.role !== "prep" && relation.role !== "follow_up") continue;
    const taskId = relation.from_type === "task" ? relation.from_id : relation.to_type === "task" ? relation.to_id : undefined;
    if (!taskId) continue;
    const task = taskById.get(taskId);
    if (!task || task.completed) continue;

    if (relation.role === "follow_up") {
      values.push({
        dedupeKey: `important_follow_up:task:${task.id}`,
        kind: "important_follow_up",
        severity: task.priority === "high" ? "warning" : "info",
        subjectType: "task",
        subjectId: task.id,
        title: `Follow up: ${taskTitle(task)}`,
        message: `${taskTitle(task)} is marked as an important follow-up.`,
        reasonCodes: ["follow_up_relationship"],
        pushEligible: task.priority === "high",
      });
      continue;
    }

    const eventId = relation.from_type === "event" ? relation.from_id : relation.to_type === "event" ? relation.to_id : undefined;
    if (!eventId) continue;
    const event = events.find((candidate) => candidate.id === eventId);
    if (!event) continue;
    const startMs = parseIso(event.start);
    if (startMs > nowMs && startMs - nowMs <= 24 * 60 * 60 * 1000) {
      values.push({
        dedupeKey: `preparation_needed:event:${event.id}:task:${task.id}`,
        kind: "preparation_needed",
        severity: startMs - nowMs <= 6 * 60 * 60 * 1000 ? "warning" : "info",
        subjectType: "event",
        subjectId: event.id,
        title: `Prepare for ${event.title}`,
        message: `${taskTitle(task)} is still open before ${event.title}.`,
        reasonCodes: ["related_preparation_incomplete"],
        pushEligible: true,
        payload: { taskId: task.id, eventStart: event.start },
        nextTransitionAt: startMs - nowMs > 6 * 60 * 60 * 1000 ? new Date(startMs - 6 * 60 * 60 * 1000).toISOString() : event.start,
      });
      addNext(next, startMs - 6 * 60 * 60 * 1000, nowMs);
      addNext(next, startMs, nowMs);
    }
  }

  for (const block of active?.blocks ?? []) {
    if (terminal.has(block.id)) continue;
    const startMs = parseIso(block.start_at);
    const endMs = parseIso(block.end_at);
    if (endMs <= nowMs) {
      const task = block.entity_type === "task" ? taskById.get(block.entity_id) : undefined;
      values.push({
        dedupeKey: `missed_block:block:${block.id}`,
        kind: "missed_block",
        severity: task?.priority === "high" ? "critical" : "warning",
        subjectType: block.entity_type,
        subjectId: block.entity_id,
        occurrenceKey: block.id,
        title: "Planned block was missed",
        message: `${task?.title ?? block.entity_id} ended without a terminal execution record.`,
        reasonCodes: ["planned_block_missed"],
        pushEligible: true,
        payload: { plannedBlockId: block.id, start: block.start_at, end: block.end_at },
      });
    } else if (!started.has(block.id) && startMs - nowMs <= 30 * 60 * 1000 && startMs >= nowMs) {
      values.push({
        dedupeKey: `at_risk_block:block:${block.id}`,
        kind: "at_risk_block",
        severity: startMs - nowMs <= 10 * 60 * 1000 ? "warning" : "info",
        subjectType: block.entity_type,
        subjectId: block.entity_id,
        occurrenceKey: block.id,
        title: "Planned work is coming up",
        message: `A planned block starts at ${block.start_at}.`,
        reasonCodes: [startMs - nowMs <= 10 * 60 * 1000 ? "block_within_10m" : "block_within_30m"],
        pushEligible: true,
        payload: { plannedBlockId: block.id, start: block.start_at, end: block.end_at },
        nextTransitionAt: startMs - nowMs > 10 * 60 * 1000 ? new Date(startMs - 10 * 60 * 1000).toISOString() : block.end_at,
      });
      addNext(next, startMs - 30 * 60 * 1000, nowMs);
      addNext(next, startMs - 10 * 60 * 1000, nowMs);
      addNext(next, endMs, nowMs);
    } else {
      addNext(next, startMs - 30 * 60 * 1000, nowMs);
      addNext(next, endMs, nowMs);
    }
  }

  const planning = readPlanningControl(sql);
  if (planning.lastChange && planning.publishedRevision > 0) {
    values.push({
      dedupeKey: `plan_changed:revision:${planning.publishedRevision}`,
      kind: "plan_changed",
      severity: "info",
      title: "Your plan changed",
      message: `${planning.lastChange.changes.length} planned item${planning.lastChange.changes.length === 1 ? "" : "s"} changed.`,
      reasonCodes: planning.lastChange.triggerCodes,
      pushEligible: false,
      payload: { publishedRevision: planning.publishedRevision, change: planning.lastChange },
    });
  }

  const dominated = new Set<string>();
  for (const value of values) {
    if (value.kind === "overdue_work" && value.subjectId) dominated.add(`upcoming_deadline:task:${value.subjectId}`);
    if (value.kind === "missed_block" && value.occurrenceKey) dominated.add(`at_risk_block:block:${value.occurrenceKey}`);
  }
  const unique = new Map<string, Candidate>();
  for (const value of values) {
    if (dominated.has(value.dedupeKey)) continue;
    const existing = unique.get(value.dedupeKey);
    if (!existing || SEVERITY_RANK[value.severity] > SEVERITY_RANK[existing.severity]) unique.set(value.dedupeKey, value);
  }
  return {
    values: [...unique.values()].sort((a, b) => a.dedupeKey.localeCompare(b.dedupeKey)),
    nextThresholdAt: next.length ? new Date(Math.min(...next)).toISOString() : undefined,
  };
}

function insertDispatch(sql: SqlExecutorLike, itemId: string, severity: AttentionSeverity, at: string): void {
  const dispatchKey = `${itemId}:${severity}`;
  sql.exec(
    `INSERT OR IGNORE INTO push_dispatches
     (id, attention_id, dispatch_key, status, severity, attempt_count, next_attempt_at, created_at, updated_at)
     VALUES (?, ?, ?, 'queued', ?, 0, ?, ?, ?)`,
    `push:${dispatchKey}`,
    itemId,
    dispatchKey,
    severity,
    at,
    at,
    at,
  );
}

function persistCandidate(sql: SqlExecutorLike, candidate: Candidate, previous: AttentionItem | undefined, now: string): AttentionItem {
  const severityEscalated = previous ? SEVERITY_RANK[candidate.severity] > SEVERITY_RANK[previous.severity] : false;
  const snoozeActive = previous?.status === "snoozed" && previous.snoozedUntil && parseIso(previous.snoozedUntil) > parseIso(now);
  let status: AttentionStatus = previous?.status ?? "active";
  let snoozedUntil = previous?.snoozedUntil;
  let acknowledgedAt = previous?.acknowledgedAt;
  if (!previous || previous.status === "resolved" || severityEscalated) {
    status = "active";
    snoozedUntil = undefined;
    acknowledgedAt = undefined;
  } else if (previous.status === "snoozed" && !snoozeActive) {
    status = "active";
    snoozedUntil = undefined;
  }

  const item: AttentionItem = {
    id: previous?.id ?? `attention:${candidate.dedupeKey}`,
    dedupeKey: candidate.dedupeKey,
    kind: candidate.kind,
    severity: candidate.severity,
    status,
    subjectType: candidate.subjectType,
    subjectId: candidate.subjectId,
    occurrenceKey: candidate.occurrenceKey,
    title: candidate.title,
    message: candidate.message,
    reasonCodes: sortedUnique(candidate.reasonCodes),
    firstSeenAt: previous?.firstSeenAt ?? now,
    lastSeenAt: now,
    snoozedUntil,
    acknowledgedAt,
    resolvedAt: undefined,
    nextTransitionAt: candidate.nextTransitionAt,
    pushEligible: candidate.pushEligible,
    payload: candidate.payload,
  };

  sql.exec(
    `INSERT INTO attention_items
     (id, dedupe_key, kind, severity, status, subject_type, subject_id, occurrence_key,
      title, message, reason_codes, first_seen_at, last_seen_at, snoozed_until,
      acknowledged_at, resolved_at, next_transition_at, push_eligible, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)
     ON CONFLICT (dedupe_key) DO UPDATE SET
       kind = excluded.kind, severity = excluded.severity, status = excluded.status,
       subject_type = excluded.subject_type, subject_id = excluded.subject_id,
       occurrence_key = excluded.occurrence_key, title = excluded.title, message = excluded.message,
       reason_codes = excluded.reason_codes, last_seen_at = excluded.last_seen_at,
       snoozed_until = excluded.snoozed_until, acknowledged_at = excluded.acknowledged_at,
       resolved_at = NULL, next_transition_at = excluded.next_transition_at,
       push_eligible = excluded.push_eligible, payload = excluded.payload`,
    item.id,
    item.dedupeKey,
    item.kind,
    item.severity,
    item.status,
    item.subjectType ?? null,
    item.subjectId ?? null,
    item.occurrenceKey ?? null,
    item.title,
    item.message,
    JSON.stringify(item.reasonCodes),
    item.firstSeenAt,
    item.lastSeenAt,
    item.snoozedUntil ?? null,
    item.acknowledgedAt ?? null,
    item.nextTransitionAt ?? null,
    item.pushEligible ? 1 : 0,
    item.payload ? JSON.stringify(item.payload) : null,
  );

  if (item.status === "active" && item.pushEligible && (!previous || previous.status === "resolved" || severityEscalated)) {
    insertDispatch(sql, item.id, item.severity, now);
  }
  return item;
}

export function evaluateAttention(storage: SchedulerStorage, now: string): AttentionEvaluationResult {
  parseIso(now);
  const prefs = readAttentionPreferences(storage.sql);
  if (!prefs.enabled) {
    storage.transaction(() => {
      storage.sql.exec("UPDATE attention_items SET status = 'resolved', resolved_at = ? WHERE status != 'resolved'", now);
      const current = readAttentionControl(storage.sql);
      writeAttentionControl(storage.sql, { ...current, status: "idle", notBefore: undefined, triggerCodes: [], lastEvaluatedAt: now, nextThresholdAt: undefined }, now);
    });
    return { items: [], control: readAttentionControl(storage.sql) };
  }

  const generated = candidates(storage.sql, now);
  const allowed = generated.values.filter((candidate) => !prefs.disabledKinds.includes(candidate.kind));
  storage.transaction(() => {
    const previousItems = readAttentionItems(storage.sql, true, 200);
    const previousByKey = new Map(previousItems.map((item) => [item.dedupeKey, item]));
    const activeKeys = new Set<string>();
    for (const candidate of allowed) {
      activeKeys.add(candidate.dedupeKey);
      persistCandidate(storage.sql, candidate, previousByKey.get(candidate.dedupeKey), now);
    }

    for (const item of previousItems) {
      if (item.status === "resolved" || activeKeys.has(item.dedupeKey)) continue;
      storage.sql.exec(
        "UPDATE attention_items SET status = 'resolved', resolved_at = ?, last_seen_at = ? WHERE id = ?",
        now,
        now,
        item.id,
      );
      storage.sql.exec(
        "UPDATE push_dispatches SET status = 'cancelled', updated_at = ? WHERE attention_id = ? AND status IN ('queued', 'sending')",
        now,
        item.id,
      );
    }

    const current = readAttentionControl(storage.sql);
    const planning = readPlanningControl(storage.sql);
    writeAttentionControl(storage.sql, {
      ...current,
      status: "idle",
      notBefore: undefined,
      triggerCodes: [],
      lastEvaluatedAt: now,
      nextThresholdAt: generated.nextThresholdAt,
      lastPlanRevisionEvaluated: planning.publishedRevision,
    }, now);
  });

  return {
    items: readAttentionItems(storage.sql),
    control: readAttentionControl(storage.sql),
    nextWakeAt: nextAttentionWake(storage.sql, now),
  };
}

export function processAttentionIfDue(storage: SchedulerStorage, now: string): AttentionEvaluationResult | null {
  const control = readAttentionControl(storage.sql);
  const nowMs = parseIso(now);
  const dueQueued = control.status === "queued" && control.notBefore && parseIso(control.notBefore) <= nowMs;
  const dueThreshold = control.nextThresholdAt && parseIso(control.nextThresholdAt) <= nowMs;
  if (!dueQueued && !dueThreshold) return null;
  return evaluateAttention(storage, now);
}

export function mutateAttentionItem(
  sql: SqlExecutorLike,
  itemId: string,
  action: "acknowledge" | "snooze",
  at: string,
  snoozeMinutes?: number,
): AttentionItem {
  const row = sql
    .exec<AttentionRow>(
      `SELECT id, dedupe_key, kind, severity, status, subject_type, subject_id, occurrence_key,
              title, message, reason_codes, first_seen_at, last_seen_at, snoozed_until,
              acknowledged_at, resolved_at, next_transition_at, push_eligible, payload
       FROM attention_items WHERE id = ? LIMIT 1`,
      itemId,
    )
    .toArray()[0];
  if (!row) throw new Error("attention_not_found");
  const current = rowToAttention(row);
  if (current.status === "resolved") return current;
  if (action === "acknowledge") {
    sql.exec(
      "UPDATE attention_items SET status = 'acknowledged', acknowledged_at = ?, snoozed_until = NULL WHERE id = ?",
      at,
      itemId,
    );
    sql.exec("UPDATE push_dispatches SET status = 'cancelled', updated_at = ? WHERE attention_id = ? AND status IN ('queued', 'sending')", at, itemId);
  } else {
    const prefs = readAttentionPreferences(sql);
    const minutes = Number.isInteger(snoozeMinutes) ? Math.max(5, Math.min(24 * 60, snoozeMinutes!)) : prefs.defaultSnoozeMinutes;
    const until = new Date(parseIso(at) + minutes * 60_000).toISOString();
    sql.exec(
      "UPDATE attention_items SET status = 'snoozed', snoozed_until = ?, acknowledged_at = NULL WHERE id = ?",
      until,
      itemId,
    );
    sql.exec("UPDATE push_dispatches SET status = 'cancelled', updated_at = ? WHERE attention_id = ? AND status IN ('queued', 'sending')", at, itemId);
  }
  return readAttentionItems(sql, true, 200).find((item) => item.id === itemId)!;
}

export function upsertPushSubscription(
  sql: SqlExecutorLike,
  input: { endpoint: string; p256dh: string; auth: string; userAgent?: string },
  at: string,
): PushSubscriptionRecord {
  if (!input.endpoint.startsWith("https://") || !input.p256dh || !input.auth) throw new Error("invalid_push_subscription");
  const id = `push-sub:${input.endpoint}`;
  sql.exec(
    `INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, user_agent, created_at, updated_at, disabled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
       user_agent = excluded.user_agent, updated_at = excluded.updated_at, disabled_at = NULL`,
    id,
    input.endpoint,
    input.p256dh,
    input.auth,
    input.userAgent ?? null,
    at,
    at,
  );
  return listPushSubscriptions(sql).find((subscription) => subscription.endpoint === input.endpoint)!;
}

function subscriptionFromRow(row: SubscriptionRow): PushSubscriptionRecord {
  return {
    id: row.id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    userAgent: row.user_agent ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    disabledAt: row.disabled_at ?? undefined,
  };
}

export function listPushSubscriptions(sql: SqlExecutorLike): PushSubscriptionRecord[] {
  return sql
    .exec<SubscriptionRow>(
      `SELECT id, endpoint, p256dh, auth, user_agent, created_at, updated_at, disabled_at
       FROM push_subscriptions WHERE disabled_at IS NULL ORDER BY created_at, id`,
    )
    .toArray()
    .map(subscriptionFromRow);
}

export function removePushSubscription(sql: SqlExecutorLike, endpoint: string, at: string): void {
  sql.exec("UPDATE push_subscriptions SET disabled_at = ?, updated_at = ? WHERE endpoint = ?", at, at, endpoint);
}

function dispatchFromRow(row: DispatchRow): PushDispatch {
  return {
    id: row.id,
    attentionId: row.attention_id,
    dispatchKey: row.dispatch_key,
    status: row.status,
    severity: row.severity,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function duePushDispatches(sql: SqlExecutorLike, now: string, limit = 10): PushDispatch[] {
  return sql
    .exec<DispatchRow>(
      `SELECT id, attention_id, dispatch_key, status, severity, attempt_count, next_attempt_at, created_at, updated_at
       FROM push_dispatches
       WHERE status IN ('queued', 'sending') AND next_attempt_at <= ?
       ORDER BY next_attempt_at, id LIMIT ?`,
      now,
      Math.max(1, Math.min(20, Math.floor(limit))),
    )
    .toArray()
    .map(dispatchFromRow);
}

export function getAttentionItem(sql: SqlExecutorLike, id: string): AttentionItem | null {
  return readAttentionItems(sql, true, 200).find((item) => item.id === id) ?? null;
}

export function markPushDispatchSending(sql: SqlExecutorLike, dispatch: PushDispatch, now: string): PushDispatch | null {
  const item = getAttentionItem(sql, dispatch.attentionId);
  if (!item || item.status !== "active" || !item.pushEligible) {
    sql.exec("UPDATE push_dispatches SET status = 'cancelled', updated_at = ? WHERE id = ?", now, dispatch.id);
    return null;
  }
  const nextLease = new Date(parseIso(now) + 2 * 60_000).toISOString();
  sql.exec(
    `UPDATE push_dispatches SET status = 'sending', attempt_count = attempt_count + 1,
      next_attempt_at = ?, updated_at = ? WHERE id = ?`,
    nextLease,
    now,
    dispatch.id,
  );
  return dueOrReadDispatch(sql, dispatch.id);
}

function dueOrReadDispatch(sql: SqlExecutorLike, id: string): PushDispatch | null {
  const row = sql
    .exec<DispatchRow>(
      `SELECT id, attention_id, dispatch_key, status, severity, attempt_count, next_attempt_at, created_at, updated_at
       FROM push_dispatches WHERE id = ? LIMIT 1`,
      id,
    )
    .toArray()[0];
  return row ? dispatchFromRow(row) : null;
}

export function recordPushDelivery(
  sql: SqlExecutorLike,
  dispatch: PushDispatch,
  subscription: PushSubscriptionRecord,
  result: { ok: boolean; status?: number; errorCode?: string; permanent?: boolean },
  at: string,
): void {
  sql.exec(
    `INSERT OR IGNORE INTO push_deliveries
     (id, dispatch_id, subscription_id, attempt, status, http_status, error_code, attempted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    `delivery:${dispatch.id}:${subscription.id}:${dispatch.attemptCount}`,
    dispatch.id,
    subscription.id,
    dispatch.attemptCount,
    result.ok ? "sent" : result.permanent ? "permanent_failure" : "retryable_failure",
    result.status ?? null,
    result.errorCode ?? null,
    at,
  );
  if (result.permanent) removePushSubscription(sql, subscription.endpoint, at);
}

export function subscriptionAlreadyDelivered(sql: SqlExecutorLike, dispatchId: string, subscriptionId: string): boolean {
  const row = sql.exec<CountRow>(
    `SELECT COUNT(*) AS count FROM push_deliveries
     WHERE dispatch_id = ? AND subscription_id = ? AND status = 'sent'`,
    dispatchId,
    subscriptionId,
  ).one();
  return row.count > 0;
}

export function finalizePushDispatch(sql: SqlExecutorLike, dispatch: PushDispatch, retryableFailures: number, at: string): void {
  if (retryableFailures === 0) {
    sql.exec("UPDATE push_dispatches SET status = 'sent', updated_at = ? WHERE id = ?", at, dispatch.id);
    incrementPushBudget(sql, at);
    return;
  }
  const retryIndex = Math.max(0, dispatch.attemptCount - 1);
  if (retryIndex >= PUSH_RETRY_DELAYS_MS.length) {
    sql.exec("UPDATE push_dispatches SET status = 'failed', updated_at = ? WHERE id = ?", at, dispatch.id);
    return;
  }
  const next = new Date(parseIso(at) + PUSH_RETRY_DELAYS_MS[retryIndex]!).toISOString();
  sql.exec(
    "UPDATE push_dispatches SET status = 'queued', next_attempt_at = ?, updated_at = ? WHERE id = ?",
    next,
    at,
    dispatch.id,
  );
}

function planningTimezone(sql: SqlExecutorLike): string {
  const state = readState<{ timezone?: unknown }>(sql, "planning_preferences");
  return typeof state?.timezone === "string" && state.timezone ? state.timezone : "UTC";
}

function localParts(at: string, timezone: string): { date: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(at));
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return { date: `${value.year}-${value.month}-${value.day}`, minute: Number(value.hour) * 60 + Number(value.minute) };
}

function clockMinute(value: string): number {
  const [hour, minute] = value.split(":").map(Number);
  return hour! * 60 + minute!;
}

export function isQuietHours(sql: SqlExecutorLike, at: string, severity: AttentionSeverity): boolean {
  const prefs = readAttentionPreferences(sql);
  if (severity === "critical" && prefs.quietHours.allowCritical) return false;
  const local = localParts(at, planningTimezone(sql));
  const start = clockMinute(prefs.quietHours.start);
  const end = clockMinute(prefs.quietHours.end);
  if (start === end) return false;
  return start < end ? local.minute >= start && local.minute < end : local.minute >= start || local.minute < end;
}

export function nextQuietHoursEnd(sql: SqlExecutorLike, at: string): string {
  const startMs = parseIso(at);
  for (let minutes = 1; minutes <= 26 * 60; minutes += 1) {
    const candidate = new Date(startMs + minutes * 60_000).toISOString();
    if (!isQuietHours(sql, candidate, "warning")) return candidate;
  }
  return new Date(startMs + 24 * 60 * 60_000).toISOString();
}

function refreshPushDay(sql: SqlExecutorLike, at: string): AttentionControlState {
  const timezone = planningTimezone(sql);
  const dayKey = localParts(at, timezone).date;
  const control = readAttentionControl(sql);
  if (control.pushDayKey === dayKey) return control;
  const next = { ...control, pushDayKey: dayKey, pushSentCount: 0 };
  writeAttentionControl(sql, next, at);
  return next;
}

function incrementPushBudget(sql: SqlExecutorLike, at: string): void {
  const control = refreshPushDay(sql, at);
  writeAttentionControl(sql, { ...control, pushSentCount: control.pushSentCount + 1 }, at);
}

export function pushPolicyDecision(
  sql: SqlExecutorLike,
  item: AttentionItem,
  at: string,
): { allowed: boolean; deferUntil?: string; reason?: "disabled" | "severity" | "quiet_hours" | "budget" } {
  const prefs = readAttentionPreferences(sql);
  if (!prefs.pushEnabled || !item.pushEligible) return { allowed: false, reason: "disabled" };
  if (SEVERITY_RANK[item.severity] < SEVERITY_RANK[prefs.pushMinSeverity]) return { allowed: false, reason: "severity" };
  if (isQuietHours(sql, at, item.severity)) return { allowed: false, reason: "quiet_hours", deferUntil: nextQuietHoursEnd(sql, at) };
  const control = refreshPushDay(sql, at);
  if (control.pushSentCount >= prefs.dailyPushBudget) return { allowed: false, reason: "budget" };
  return { allowed: true };
}

export function deferPushDispatch(sql: SqlExecutorLike, dispatchId: string, until: string, at: string): void {
  sql.exec(
    "UPDATE push_dispatches SET status = 'queued', next_attempt_at = ?, updated_at = ? WHERE id = ?",
    until,
    at,
    dispatchId,
  );
}

export function cancelPushDispatch(sql: SqlExecutorLike, dispatchId: string, at: string): void {
  sql.exec("UPDATE push_dispatches SET status = 'cancelled', updated_at = ? WHERE id = ?", at, dispatchId);
}

export function nextAttentionWake(sql: SqlExecutorLike, now: string): string | undefined {
  const nowMs = parseIso(now);
  const control = readAttentionControl(sql);
  const values: number[] = [];
  if (control.status === "queued" && control.notBefore) addNext(values, parseIso(control.notBefore), nowMs);
  if (control.nextThresholdAt) addNext(values, parseIso(control.nextThresholdAt), nowMs);
  for (const item of readAttentionItems(sql, false, 200)) {
    if (item.status === "snoozed" && item.snoozedUntil) addNext(values, parseIso(item.snoozedUntil), nowMs);
    if (item.nextTransitionAt) addNext(values, parseIso(item.nextTransitionAt), nowMs);
  }
  const dispatch = sql
    .exec<DispatchRow>(
      `SELECT id, attention_id, dispatch_key, status, severity, attempt_count, next_attempt_at, created_at, updated_at
       FROM push_dispatches WHERE status IN ('queued', 'sending') ORDER BY next_attempt_at LIMIT 1`,
    )
    .toArray()[0];
  if (dispatch) addNext(values, parseIso(dispatch.next_attempt_at), nowMs);
  return values.length ? new Date(Math.min(...values)).toISOString() : undefined;
}
