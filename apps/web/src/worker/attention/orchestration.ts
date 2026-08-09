import type {
  Constraint,
  EntityRelationship,
  EntityType,
  Event,
  ExecutionRecord,
  LifeOSEntity,
  Project,
  Task,
} from "@lifeos/core";
import { canonicalStringify } from "@lifeos/scheduler";
import { planningStatusView, readPlanningControl } from "../automatic-replanning";
import { readActivePlan, readPlanningPreferences, type SchedulerStorage } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";
import { evaluateAttentionCandidates } from "./evaluator";
import {
  ATTENTION_CONTROL_NAMESPACE,
  ATTENTION_KINDS,
  ATTENTION_PREFERENCES_NAMESPACE,
  ATTENTION_SEVERITY_RANK,
  DEFAULT_ATTENTION_PREFERENCES,
  type AttentionCandidate,
  type AttentionControlState,
  type AttentionItem,
  type AttentionKind,
  type AttentionPreferences,
  type AttentionSeverity,
  type AttentionStatus,
  type PushSubscriptionRecord,
} from "./types";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface StateRow extends Record<string, SqlScalar> { payload: string }
interface EntityRow extends Record<string, SqlScalar> { entity_type: EntityType; payload: string }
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
  dominance_key: string;
  dominance_rank: number;
  kind: AttentionKind;
  severity: AttentionSeverity;
  status: AttentionStatus;
  source_type: AttentionItem["sourceType"];
  source_id: string;
  source_occurrence_key: string | null;
  title: string;
  body: string;
  condition_hash: string;
  action_at: string | null;
  payload: string;
  first_detected_at: string;
  last_detected_at: string;
  activated_at: string;
  acknowledged_at: string | null;
  snoozed_until: string | null;
  resolved_at: string | null;
  updated_at: string;
  version: number;
}
interface PushSubscriptionRow extends Record<string, SqlScalar> {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  device_label: string | null;
  created_at: string;
  updated_at: string;
  last_success_at: string | null;
  last_failure_at: string | null;
  failure_count: number;
  disabled_at: string | null;
}
interface TimeRow extends Record<string, SqlScalar> { value: string | null }

export const ATTENTION_QUIET_DEBOUNCE_MS = 2_000;
export const ATTENTION_MAX_COALESCING_MS = 10_000;

function validMs(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new RangeError("Attention timestamp is invalid");
  return parsed;
}

function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort();
}

function readState<T>(sql: SqlExecutorLike, namespace: string): T | null {
  const row = sql.exec<StateRow>("SELECT payload FROM system_state WHERE namespace = ? LIMIT 1", namespace).toArray()[0];
  if (!row) return null;
  try { return JSON.parse(row.payload) as T; } catch { return null; }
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

function isClock(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function kindMap(input: unknown, fallback: Record<AttentionKind, boolean>): Record<AttentionKind, boolean> {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  return Object.fromEntries(
    ATTENTION_KINDS.map((kind) => [kind, typeof source[kind] === "boolean" ? source[kind] : fallback[kind]]),
  ) as Record<AttentionKind, boolean>;
}

export function readAttentionPreferences(sql: SqlExecutorLike): AttentionPreferences {
  const raw = readState<Partial<AttentionPreferences>>(sql, ATTENTION_PREFERENCES_NAMESPACE);
  if (!raw) return structuredClone(DEFAULT_ATTENTION_PREFERENCES);
  const severity = raw.pushMinimumSeverity;
  return {
    version: 1,
    inAppEnabled: raw.inAppEnabled ?? true,
    enabledKinds: kindMap(raw.enabledKinds, DEFAULT_ATTENTION_PREFERENCES.enabledKinds),
    pushEnabled: raw.pushEnabled ?? false,
    pushKinds: kindMap(raw.pushKinds, DEFAULT_ATTENTION_PREFERENCES.pushKinds),
    pushMinimumSeverity: severity === "info" || severity === "urgent" ? severity : "important",
    quietHours: {
      enabled: raw.quietHours?.enabled ?? true,
      start: isClock(raw.quietHours?.start) ? raw.quietHours.start : "22:00",
      end: isClock(raw.quietHours?.end) ? raw.quietHours.end : "07:00",
    },
    maxPushPerLocalDay: Number.isInteger(raw.maxPushPerLocalDay)
      ? Math.max(0, Math.min(24, raw.maxPushPerLocalDay!))
      : DEFAULT_ATTENTION_PREFERENCES.maxPushPerLocalDay,
    defaultSnoozeMinutes: Number.isInteger(raw.defaultSnoozeMinutes)
      ? Math.max(5, Math.min(10_080, raw.defaultSnoozeMinutes!))
      : DEFAULT_ATTENTION_PREFERENCES.defaultSnoozeMinutes,
  };
}

export function updateAttentionPreferences(sql: SqlExecutorLike, input: unknown, at: string): AttentionPreferences {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Attention preferences must be an object");
  const patch = input as Record<string, unknown>;
  const allowed = new Set(["inAppEnabled", "enabledKinds", "pushEnabled", "pushKinds", "pushMinimumSeverity", "quietHours", "maxPushPerLocalDay", "defaultSnoozeMinutes"]);
  for (const key of Object.keys(patch)) if (!allowed.has(key)) throw new TypeError(`Unsupported attention preference: ${key}`);
  const current = readAttentionPreferences(sql);
  const next: AttentionPreferences = {
    ...current,
    ...(typeof patch.inAppEnabled === "boolean" ? { inAppEnabled: patch.inAppEnabled } : {}),
    ...(typeof patch.pushEnabled === "boolean" ? { pushEnabled: patch.pushEnabled } : {}),
    enabledKinds: patch.enabledKinds === undefined ? current.enabledKinds : kindMap(patch.enabledKinds, current.enabledKinds),
    pushKinds: patch.pushKinds === undefined ? current.pushKinds : kindMap(patch.pushKinds, current.pushKinds),
    pushMinimumSeverity: patch.pushMinimumSeverity === "info" || patch.pushMinimumSeverity === "important" || patch.pushMinimumSeverity === "urgent"
      ? patch.pushMinimumSeverity : current.pushMinimumSeverity,
    quietHours: patch.quietHours && typeof patch.quietHours === "object" && !Array.isArray(patch.quietHours)
      ? {
          enabled: typeof (patch.quietHours as Record<string, unknown>).enabled === "boolean" ? (patch.quietHours as Record<string, boolean>).enabled : current.quietHours.enabled,
          start: isClock((patch.quietHours as Record<string, unknown>).start) ? (patch.quietHours as Record<string, string>).start : current.quietHours.start,
          end: isClock((patch.quietHours as Record<string, unknown>).end) ? (patch.quietHours as Record<string, string>).end : current.quietHours.end,
        }
      : current.quietHours,
    maxPushPerLocalDay: Number.isInteger(patch.maxPushPerLocalDay) ? Math.max(0, Math.min(24, Number(patch.maxPushPerLocalDay))) : current.maxPushPerLocalDay,
    defaultSnoozeMinutes: Number.isInteger(patch.defaultSnoozeMinutes) ? Math.max(5, Math.min(10_080, Number(patch.defaultSnoozeMinutes))) : current.defaultSnoozeMinutes,
  };
  writeState(sql, ATTENTION_PREFERENCES_NAMESPACE, next, at);
  return next;
}

function defaultControl(): AttentionControlState {
  return { version: 1, attentionStateVersion: 0, status: "idle", lastSeenPublishedRevision: 0 };
}

export function readAttentionControl(sql: SqlExecutorLike): AttentionControlState {
  const raw = readState<Partial<AttentionControlState>>(sql, ATTENTION_CONTROL_NAMESPACE);
  if (!raw) return defaultControl();
  return {
    version: 1,
    attentionStateVersion: Number.isInteger(raw.attentionStateVersion) ? raw.attentionStateVersion! : 0,
    status: raw.status === "queued" || raw.status === "error" ? raw.status : "idle",
    pending: raw.pending,
    lastEvaluatedAt: raw.lastEvaluatedAt,
    nextEvaluationAt: raw.nextEvaluationAt,
    lastSeenPublishedRevision: Number.isInteger(raw.lastSeenPublishedRevision) ? raw.lastSeenPublishedRevision! : 0,
    lastError: raw.lastError,
  };
}

export function writeAttentionControl(sql: SqlExecutorLike, control: AttentionControlState, at: string): void {
  writeState(sql, ATTENTION_CONTROL_NAMESPACE, control, at);
}

export function enqueueAttentionEvaluation(sql: SqlExecutorLike, reason: string, at: string, immediate = false): AttentionControlState {
  const nowMs = validMs(at);
  const current = readAttentionControl(sql);
  const firstTriggerAt = current.pending?.firstTriggerAt ?? at;
  const firstMs = validMs(firstTriggerAt);
  const version = current.attentionStateVersion + 1;
  const next: AttentionControlState = {
    ...current,
    attentionStateVersion: version,
    status: "queued",
    pending: {
      targetStateVersion: version,
      firstTriggerAt,
      lastTriggerAt: at,
      notBefore: new Date(immediate ? nowMs : Math.min(nowMs + ATTENTION_QUIET_DEBOUNCE_MS, firstMs + ATTENTION_MAX_COALESCING_MS)).toISOString(),
      reasons: sortedUnique([...(current.pending?.reasons ?? []), reason]),
    },
    lastError: undefined,
  };
  writeAttentionControl(sql, next, at);
  return next;
}

function attentionProjection(entityType: EntityType, entity: LifeOSEntity | null): string | null {
  if (!entity) return null;
  if (entityType === "task") {
    const task = entity as Task;
    return canonicalStringify({ id: task.id, title: task.title, due: task.due, priority: task.priority, completed: task.completed });
  }
  if (entityType === "event") {
    const event = entity as Event;
    return canonicalStringify({ id: event.id, title: event.title, start: event.start, end: event.end, schedulingType: event.schedulingType });
  }
  if (entityType === "project") {
    const project = entity as Project;
    return canonicalStringify({ id: project.id, title: project.title, status: project.status, priority: project.priority, targetDate: project.targetDate });
  }
  if (entityType === "constraint") {
    const constraint = entity as Constraint;
    return canonicalStringify({ id: constraint.id, enabled: constraint.enabled, strength: constraint.strength, kind: constraint.kind, scope: constraint.scope, rule: constraint.rule });
  }
  return null;
}

export function attentionProjectionChanged(entityType: EntityType, previous: LifeOSEntity | null, next: LifeOSEntity | null): boolean {
  const before = attentionProjection(entityType, previous);
  const after = attentionProjection(entityType, next);
  if (before === null && after === null) return false;
  return before !== after;
}

function rowToAttention(row: AttentionRow): AttentionItem {
  return {
    id: row.id,
    dedupeKey: row.dedupe_key,
    dominanceKey: row.dominance_key,
    dominanceRank: row.dominance_rank,
    kind: row.kind,
    severity: row.severity,
    status: row.status,
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceOccurrenceKey: row.source_occurrence_key ?? undefined,
    title: row.title,
    body: row.body,
    conditionHash: row.condition_hash,
    actionAt: row.action_at ?? undefined,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    firstDetectedAt: row.first_detected_at,
    lastDetectedAt: row.last_detected_at,
    activatedAt: row.activated_at,
    acknowledgedAt: row.acknowledged_at ?? undefined,
    snoozedUntil: row.snoozed_until ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    updatedAt: row.updated_at,
    version: row.version,
  };
}

export function readAttentionItems(sql: SqlExecutorLike, includeResolved = false, limit = 100): AttentionItem[] {
  const bounded = Math.max(1, Math.min(250, Math.floor(limit)));
  const where = includeResolved ? "" : "WHERE status IN ('active', 'snoozed')";
  return sql.exec<AttentionRow>(
    `SELECT id, dedupe_key, dominance_key, dominance_rank, kind, severity, status, source_type,
            source_id, source_occurrence_key, title, body, condition_hash, action_at, payload,
            first_detected_at, last_detected_at, activated_at, acknowledged_at, snoozed_until,
            resolved_at, updated_at, version FROM attention_items ${where}
     ORDER BY CASE severity WHEN 'urgent' THEN 3 WHEN 'important' THEN 2 ELSE 1 END DESC,
              COALESCE(action_at, '9999-12-31T23:59:59.999Z') ASC, dedupe_key ASC LIMIT ?`,
    bounded,
  ).toArray().map(rowToAttention);
}

function readExecution(row: ExecutionRow): ExecutionRecord {
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    plannedBlockId: row.planned_block_id ?? undefined,
    occurrenceKey: row.occurrence_key ?? undefined,
    startedAt: row.started_at ?? undefined,
    endedAt: row.ended_at ?? undefined,
    status: row.status,
    actualMinutes: row.actual_minutes ?? undefined,
    metrics: row.metrics ? JSON.parse(row.metrics) as Record<string, number> : undefined,
    recordedAt: row.recorded_at,
    source: row.source,
  };
}

function loadInput(storage: SchedulerStorage, now: string, lastSeenPublishedRevision: number) {
  const entities = storage.sql.exec<EntityRow>(
    "SELECT entity_type, payload FROM entities WHERE entity_type IN ('task', 'event', 'project') ORDER BY entity_type, id",
  ).toArray();
  const relationships = storage.sql.exec<RelationshipRow>(
    `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at FROM relationships ORDER BY id`,
  ).toArray().map((row): EntityRelationship => ({
    id: row.id,
    type: row.relationship_type,
    from: { entityType: row.from_type, entityId: row.from_id },
    to: { entityType: row.to_type, entityId: row.to_id },
    role: row.role ?? undefined,
    createdAt: row.created_at,
  }));
  const executionRecords = storage.sql.exec<ExecutionRow>(
    `SELECT id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
            status, actual_minutes, metrics, recorded_at, source FROM execution_history ORDER BY recorded_at, id`,
  ).toArray().map(readExecution);
  return {
    now,
    timezone: readPlanningPreferences(storage.sql).timezone,
    tasks: entities.filter((row) => row.entity_type === "task").map((row) => JSON.parse(row.payload) as Task),
    events: entities.filter((row) => row.entity_type === "event").map((row) => JSON.parse(row.payload) as Event),
    projects: entities.filter((row) => row.entity_type === "project").map((row) => JSON.parse(row.payload) as Project),
    relationships,
    activePlan: readActivePlan(storage.sql),
    executionRecords,
    planningControl: readPlanningControl(storage.sql),
    lastSeenPublishedRevision,
  };
}

function queueDispatch(sql: SqlExecutorLike, item: AttentionItem, preferences: AttentionPreferences, at: string): void {
  if (!preferences.pushEnabled || !preferences.pushKinds[item.kind] || item.status !== "active") return;
  if (ATTENTION_SEVERITY_RANK[item.severity] < ATTENTION_SEVERITY_RANK[preferences.pushMinimumSeverity]) return;
  const notificationKey = `${item.id}:${item.conditionHash}:${item.severity}`;
  sql.exec(
    `INSERT INTO push_dispatches
     (id, notification_key, attention_id, condition_hash, severity, status, attempt, not_before,
      created_at, updated_at, sent_at, error_code, local_day_key)
     VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, NULL, NULL, NULL)
     ON CONFLICT (notification_key) DO UPDATE SET
       status = CASE WHEN push_dispatches.status IN ('cancelled', 'suppressed') THEN 'queued' ELSE push_dispatches.status END,
       not_before = CASE WHEN push_dispatches.status IN ('cancelled', 'suppressed') THEN excluded.not_before ELSE push_dispatches.not_before END,
       updated_at = excluded.updated_at,
       error_code = CASE WHEN push_dispatches.status IN ('cancelled', 'suppressed') THEN NULL ELSE push_dispatches.error_code END`,
    `dispatch:${notificationKey}`,
    notificationKey,
    item.id,
    item.conditionHash,
    item.severity,
    at,
    at,
    at,
  );
}

function persistCandidate(sql: SqlExecutorLike, candidate: AttentionCandidate, previous: AttentionItem | undefined, preferences: AttentionPreferences, at: string): AttentionItem {
  const severityEscalated = previous ? ATTENTION_SEVERITY_RANK[candidate.severity] > ATTENTION_SEVERITY_RANK[previous.severity] : false;
  const snoozeExpired = previous?.status === "snoozed" && previous.snoozedUntil && validMs(previous.snoozedUntil) <= validMs(at);
  const reactivate = !previous || previous.status === "resolved" || previous.conditionHash !== candidate.conditionHash || severityEscalated || Boolean(snoozeExpired);
  const item: AttentionItem = {
    ...candidate,
    id: previous?.id ?? `attention:${candidate.dedupeKey}`,
    status: reactivate ? "active" : previous!.status,
    firstDetectedAt: previous?.firstDetectedAt ?? at,
    lastDetectedAt: at,
    activatedAt: reactivate ? at : previous!.activatedAt,
    acknowledgedAt: reactivate ? undefined : previous!.acknowledgedAt,
    snoozedUntil: reactivate ? undefined : previous!.snoozedUntil,
    resolvedAt: undefined,
    updatedAt: at,
    version: previous ? previous.version + 1 : 1,
  };
  sql.exec(
    `INSERT INTO attention_items
     (id, dedupe_key, dominance_key, dominance_rank, kind, severity, status, source_type, source_id,
      source_occurrence_key, title, body, condition_hash, action_at, payload, first_detected_at,
      last_detected_at, activated_at, acknowledged_at, snoozed_until, resolved_at, updated_at, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
     ON CONFLICT (dedupe_key) DO UPDATE SET dominance_key = excluded.dominance_key,
      dominance_rank = excluded.dominance_rank, kind = excluded.kind, severity = excluded.severity,
      status = excluded.status, source_type = excluded.source_type, source_id = excluded.source_id,
      source_occurrence_key = excluded.source_occurrence_key, title = excluded.title, body = excluded.body,
      condition_hash = excluded.condition_hash, action_at = excluded.action_at, payload = excluded.payload,
      last_detected_at = excluded.last_detected_at, activated_at = excluded.activated_at,
      acknowledged_at = excluded.acknowledged_at, snoozed_until = excluded.snoozed_until,
      resolved_at = NULL, updated_at = excluded.updated_at, version = excluded.version`,
    item.id, item.dedupeKey, item.dominanceKey, item.dominanceRank, item.kind, item.severity, item.status,
    item.sourceType, item.sourceId, item.sourceOccurrenceKey ?? null, item.title, item.body, item.conditionHash,
    item.actionAt ?? null, JSON.stringify(item.payload), item.firstDetectedAt, item.lastDetectedAt,
    item.activatedAt, item.acknowledgedAt ?? null, item.snoozedUntil ?? null, item.updatedAt, item.version,
  );
  queueDispatch(sql, item, preferences, at);
  return item;
}

function reconcile(storage: SchedulerStorage, candidates: AttentionCandidate[], observedRevision: number, at: string): AttentionItem[] {
  const preferences = readAttentionPreferences(storage.sql);
  const existing = readAttentionItems(storage.sql, true, 250);
  const byKey = new Map(existing.map((item) => [item.dedupeKey, item]));
  const desired = candidates.filter((candidate) => preferences.enabledKinds[candidate.kind]);
  const desiredKeys = new Set(desired.map((candidate) => candidate.dedupeKey));
  const updated: AttentionItem[] = [];
  for (const candidate of desired) updated.push(persistCandidate(storage.sql, candidate, byKey.get(candidate.dedupeKey), preferences, at));

  for (const item of existing) {
    if (item.status === "resolved" || desiredKeys.has(item.dedupeKey)) continue;
    const revision = item.kind === "plan_changed" && typeof item.payload.publishedRevision === "number" ? item.payload.publishedRevision : undefined;
    if (revision === observedRevision) continue;
    storage.sql.exec(
      "UPDATE attention_items SET status = 'resolved', resolved_at = ?, updated_at = ?, version = version + 1 WHERE id = ?",
      at,
      at,
      item.id,
    );
    storage.sql.exec(
      `UPDATE push_dispatches SET status = 'cancelled', updated_at = ?, error_code = 'attention_resolved'
       WHERE attention_id = ? AND status IN ('queued', 'retry', 'sending')`,
      at,
      item.id,
    );
  }
  return updated;
}

function earliest(values: Array<string | undefined>): string | undefined {
  return values.filter((value): value is string => Boolean(value)).sort()[0];
}

function earliestSnooze(sql: SqlExecutorLike, now: string): string | undefined {
  return sql.exec<TimeRow>(
    "SELECT MIN(snoozed_until) AS value FROM attention_items WHERE status = 'snoozed' AND snoozed_until > ?",
    now,
  ).one().value ?? undefined;
}

export interface AttentionProcessResult {
  status: "idle" | "deferred" | "evaluated" | "error";
  scheduleAt?: string;
  items: AttentionItem[];
  control: AttentionControlState;
}

export function processPendingAttention(storage: SchedulerStorage, now: string): AttentionProcessResult {
  const nowMs = validMs(now);
  const before = readAttentionControl(storage.sql);
  const pendingDue = before.pending ? validMs(before.pending.notBefore) <= nowMs : false;
  const thresholdDue = before.nextEvaluationAt ? validMs(before.nextEvaluationAt) <= nowMs : false;
  const snoozeDue = readAttentionItems(storage.sql, true, 250).some(
    (item) => item.status === "snoozed" && item.snoozedUntil && validMs(item.snoozedUntil) <= nowMs,
  );
  if (!pendingDue && !thresholdDue && !snoozeDue) {
    return {
      status: before.pending || before.nextEvaluationAt ? "deferred" : "idle",
      scheduleAt: nextAttentionWakeAt(storage.sql, now),
      items: readAttentionItems(storage.sql),
      control: before,
    };
  }
  try {
    const result = evaluateAttentionCandidates(loadInput(storage, now, before.lastSeenPublishedRevision));
    let stale = false;
    storage.transaction(() => {
      const latest = readAttentionControl(storage.sql);
      if (before.pending && latest.attentionStateVersion !== before.attentionStateVersion) {
        stale = true;
        return;
      }
      reconcile(storage, result.candidates, result.observedPublishedRevision, now);
      writeAttentionControl(storage.sql, {
        ...latest,
        status: "idle",
        pending: undefined,
        lastEvaluatedAt: now,
        nextEvaluationAt: earliest([result.nextEvaluationAt, earliestSnooze(storage.sql, now)]),
        lastSeenPublishedRevision: Math.max(latest.lastSeenPublishedRevision, result.observedPublishedRevision),
        lastError: undefined,
      }, now);
    });
    const control = readAttentionControl(storage.sql);
    return {
      status: stale ? "deferred" : "evaluated",
      scheduleAt: nextAttentionWakeAt(storage.sql, now),
      items: readAttentionItems(storage.sql),
      control,
    };
  } catch (error) {
    const retryAt = new Date(nowMs + 5 * 60_000).toISOString();
    storage.transaction(() => {
      const current = readAttentionControl(storage.sql);
      writeAttentionControl(storage.sql, {
        ...current,
        status: "error",
        nextEvaluationAt: retryAt,
        lastError: { message: error instanceof Error ? error.message : "Attention evaluation failed", at: now },
      }, now);
    });
    return { status: "error", scheduleAt: retryAt, items: readAttentionItems(storage.sql), control: readAttentionControl(storage.sql) };
  }
}

export function evaluateAttentionNow(storage: SchedulerStorage, now: string): AttentionProcessResult {
  storage.transaction(() => enqueueAttentionEvaluation(storage.sql, "manual_attention_refresh", now, true));
  return processPendingAttention(storage, now);
}

export function applyAttentionAction(sql: SqlExecutorLike, input: unknown, at: string): AttentionItem {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Attention action must be an object");
  const value = input as Record<string, unknown>;
  if (typeof value.attentionId !== "string") throw new TypeError("attentionId is required");
  if (value.action !== "acknowledge" && value.action !== "snooze" && value.action !== "unsnooze") throw new TypeError("Attention action is invalid");
  const item = readAttentionItems(sql, true, 250).find((candidate) => candidate.id === value.attentionId);
  if (!item) throw new RangeError("Attention item was not found");
  if (item.status === "resolved") throw new RangeError("Resolved attention cannot be changed");

  if (value.action === "acknowledge") {
    sql.exec("UPDATE attention_items SET status = 'acknowledged', acknowledged_at = ?, snoozed_until = NULL, updated_at = ?, version = version + 1 WHERE id = ?", at, at, item.id);
  } else if (value.action === "snooze") {
    const preferences = readAttentionPreferences(sql);
    const minutes = value.minutes === undefined ? preferences.defaultSnoozeMinutes : Number(value.minutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 10_080) throw new TypeError("Snooze minutes must be between 5 and 10080");
    const until = new Date(validMs(at) + minutes * 60_000).toISOString();
    sql.exec("UPDATE attention_items SET status = 'snoozed', snoozed_until = ?, acknowledged_at = NULL, updated_at = ?, version = version + 1 WHERE id = ?", until, at, item.id);
  } else {
    sql.exec("UPDATE attention_items SET status = 'active', snoozed_until = NULL, acknowledged_at = NULL, activated_at = ?, updated_at = ?, version = version + 1 WHERE id = ?", at, at, item.id);
  }

  if (value.action !== "unsnooze") {
    sql.exec(
      `UPDATE push_dispatches SET status = 'cancelled', updated_at = ?, error_code = 'user_suppressed'
       WHERE attention_id = ? AND status IN ('queued', 'retry', 'sending')`,
      at,
      item.id,
    );
  } else {
    const refreshed = readAttentionItems(sql, true, 250).find((candidate) => candidate.id === item.id)!;
    queueDispatch(sql, refreshed, readAttentionPreferences(sql), at);
  }
  return readAttentionItems(sql, true, 250).find((candidate) => candidate.id === item.id)!;
}

function rowToSubscription(row: PushSubscriptionRow): PushSubscriptionRecord {
  return {
    id: row.id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    deviceLabel: row.device_label ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSuccessAt: row.last_success_at ?? undefined,
    lastFailureAt: row.last_failure_at ?? undefined,
    failureCount: row.failure_count,
    disabledAt: row.disabled_at ?? undefined,
  };
}

export function listPushSubscriptions(sql: SqlExecutorLike): PushSubscriptionRecord[] {
  return sql.exec<PushSubscriptionRow>(
    `SELECT id, endpoint, p256dh, auth, device_label, created_at, updated_at, last_success_at,
            last_failure_at, failure_count, disabled_at FROM push_subscriptions ORDER BY created_at, id`,
  ).toArray().map(rowToSubscription);
}

export function upsertPushSubscription(sql: SqlExecutorLike, input: unknown, at: string): PushSubscriptionRecord {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Push subscription must be an object");
  const value = input as Record<string, unknown>;
  if (typeof value.endpoint !== "string" || !value.endpoint.startsWith("https://") || value.endpoint.length > 2048) throw new TypeError("Push subscription endpoint is invalid");
  const keys = value.keys;
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) throw new TypeError("Push subscription keys are required");
  const keyRecord = keys as Record<string, unknown>;
  if (typeof keyRecord.p256dh !== "string" || keyRecord.p256dh.length < 20 || typeof keyRecord.auth !== "string" || keyRecord.auth.length < 8) throw new TypeError("Push subscription keys are invalid");
  const existing = listPushSubscriptions(sql).find((subscription) => subscription.endpoint === value.endpoint);
  const id = existing?.id ?? crypto.randomUUID();
  const createdAt = existing?.createdAt ?? at;
  sql.exec(
    `INSERT INTO push_subscriptions
     (id, endpoint, p256dh, auth, device_label, created_at, updated_at, last_success_at, last_failure_at, failure_count, disabled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, NULL)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
      device_label = excluded.device_label, updated_at = excluded.updated_at, failure_count = 0, disabled_at = NULL`,
    id,
    value.endpoint,
    keyRecord.p256dh,
    keyRecord.auth,
    typeof value.deviceLabel === "string" ? value.deviceLabel.slice(0, 120) : null,
    createdAt,
    at,
  );
  sql.exec(
    `UPDATE push_dispatches SET status = 'queued', not_before = ?, updated_at = ?, error_code = NULL
     WHERE status = 'suppressed' AND error_code = 'no_subscriptions'
       AND attention_id IN (SELECT id FROM attention_items WHERE status = 'active')`,
    at,
    at,
  );
  return listPushSubscriptions(sql).find((subscription) => subscription.id === id)!;
}

export function deletePushSubscription(sql: SqlExecutorLike, subscriptionId: string, at: string): boolean {
  const existing = listPushSubscriptions(sql).find((subscription) => subscription.id === subscriptionId);
  if (!existing) return false;
  sql.exec("UPDATE push_subscriptions SET disabled_at = ?, updated_at = ? WHERE id = ?", at, at, subscriptionId);
  return true;
}

export function nextAttentionWakeAt(sql: SqlExecutorLike, now: string): string | undefined {
  const control = readAttentionControl(sql);
  const dispatch = sql.exec<TimeRow>(
    "SELECT MIN(not_before) AS value FROM push_dispatches WHERE status IN ('queued', 'retry', 'sending')",
  ).one().value ?? undefined;
  return earliest([control.pending?.notBefore, control.nextEvaluationAt, earliestSnooze(sql, now), dispatch]);
}

export function nextUnifiedWakeAt(sql: SqlExecutorLike, now = new Date().toISOString()): string | undefined {
  return earliest([planningStatusView(sql).pending?.notBefore, nextAttentionWakeAt(sql, now)]);
}

export function attentionStatusResponse(sql: SqlExecutorLike): { items: AttentionItem[]; control: AttentionControlState; preferences: AttentionPreferences } {
  const preferences = readAttentionPreferences(sql);
  return { items: preferences.inAppEnabled ? readAttentionItems(sql) : [], control: readAttentionControl(sql), preferences };
}
