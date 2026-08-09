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
import { readPlanningControl } from "../automatic-replanning";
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
  type AttentionEvaluationResult,
  type AttentionItem,
  type AttentionKind,
  type AttentionPreferences,
  type AttentionSeverity,
  type PushSubscriptionRecord,
} from "./types";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;
const QUIET_DEBOUNCE_MS = 2_000;
const MAX_COALESCING_MS = 10_000;

interface StateRow extends Record<string, SqlScalar> { payload: string }
interface EntityRow extends Record<string, SqlScalar> { entity_type: EntityType; id: string; payload: string; updated_at: string }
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
  status: AttentionItem["status"];
  title: string;
  body: string;
  source_type: AttentionCandidate["sourceType"];
  source_id: string;
  source_occurrence_key: string | null;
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
interface SubscriptionRow extends Record<string, SqlScalar> {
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

function parseIso(value: string): number {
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

function validClock(value: unknown, fallback: string): string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback;
}

function normalizeKinds(value: unknown, fallback: Record<AttentionKind, boolean>): Record<AttentionKind, boolean> {
  const source = value && typeof value === "object" ? value as Record<string, unknown> : {};
  return Object.fromEntries(ATTENTION_KINDS.map((kind) => [kind, typeof source[kind] === "boolean" ? source[kind] : fallback[kind]])) as Record<AttentionKind, boolean>;
}

export function readAttentionPreferences(sql: SqlExecutorLike): AttentionPreferences {
  const raw = readState<Partial<AttentionPreferences>>(sql, ATTENTION_PREFERENCES_NAMESPACE);
  if (!raw) return structuredClone(DEFAULT_ATTENTION_PREFERENCES);
  const severity: AttentionSeverity = raw.pushMinimumSeverity === "urgent" || raw.pushMinimumSeverity === "info"
    ? raw.pushMinimumSeverity
    : "important";
  return {
    version: 1,
    inAppEnabled: raw.inAppEnabled ?? true,
    enabledKinds: normalizeKinds(raw.enabledKinds, DEFAULT_ATTENTION_PREFERENCES.enabledKinds),
    pushEnabled: raw.pushEnabled ?? false,
    pushKinds: normalizeKinds(raw.pushKinds, DEFAULT_ATTENTION_PREFERENCES.pushKinds),
    pushMinimumSeverity: severity,
    quietHours: {
      enabled: raw.quietHours?.enabled ?? true,
      start: validClock(raw.quietHours?.start, "22:00"),
      end: validClock(raw.quietHours?.end, "07:00"),
    },
    maxPushPerLocalDay: Number.isInteger(raw.maxPushPerLocalDay) ? Math.max(0, Math.min(20, raw.maxPushPerLocalDay!)) : 6,
    defaultSnoozeMinutes: Number.isInteger(raw.defaultSnoozeMinutes) ? Math.max(5, Math.min(24 * 60, raw.defaultSnoozeMinutes!)) : 60,
  };
}

export function updateAttentionPreferences(
  sql: SqlExecutorLike,
  patch: Partial<Omit<AttentionPreferences, "version">>,
  at: string,
): AttentionPreferences {
  const current = readAttentionPreferences(sql);
  const raw: Partial<AttentionPreferences> = {
    ...current,
    ...patch,
    quietHours: patch.quietHours ? { ...current.quietHours, ...patch.quietHours } : current.quietHours,
    enabledKinds: patch.enabledKinds ? { ...current.enabledKinds, ...patch.enabledKinds } : current.enabledKinds,
    pushKinds: patch.pushKinds ? { ...current.pushKinds, ...patch.pushKinds } : current.pushKinds,
  };
  writeState(sql, ATTENTION_PREFERENCES_NAMESPACE, raw, at);
  const normalized = readAttentionPreferences(sql);
  writeState(sql, ATTENTION_PREFERENCES_NAMESPACE, normalized, at);
  return normalized;
}

function defaultControl(): AttentionControlState {
  return {
    version: 1,
    attentionStateVersion: 0,
    status: "idle",
    lastSeenPublishedRevision: 0,
  };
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

export function enqueueAttentionEvaluation(
  sql: SqlExecutorLike,
  reason: string,
  at: string,
  immediate = false,
): AttentionControlState {
  const atMs = parseIso(at);
  const current = readAttentionControl(sql);
  const version = current.attentionStateVersion + 1;
  const firstTriggerAt = current.pending?.firstTriggerAt ?? at;
  const firstMs = parseIso(firstTriggerAt);
  const notBeforeMs = immediate ? atMs : Math.min(atMs + QUIET_DEBOUNCE_MS, firstMs + MAX_COALESCING_MS);
  const next: AttentionControlState = {
    ...current,
    attentionStateVersion: version,
    status: "queued",
    pending: {
      targetStateVersion: version,
      firstTriggerAt,
      lastTriggerAt: at,
      notBefore: new Date(notBeforeMs).toISOString(),
      reasons: sortedUnique([...(current.pending?.reasons ?? []), reason]),
    },
    lastError: undefined,
  };
  writeAttentionControl(sql, next, at);
  return next;
}

export function attentionProjectionForEntity(entityType: EntityType, entity: LifeOSEntity): string | null {
  if (entityType === "task") {
    const value = entity as Task;
    return canonicalStringify({ id: value.id, title: value.title, due: value.due, priority: value.priority, completed: value.completed });
  }
  if (entityType === "event") {
    const value = entity as Event;
    return canonicalStringify({ id: value.id, title: value.title, start: value.start, end: value.end, schedulingType: value.schedulingType });
  }
  if (entityType === "project") {
    const value = entity as Project;
    return canonicalStringify({ id: value.id, title: value.title, status: value.status, priority: value.priority, targetDate: value.targetDate });
  }
  if (entityType === "constraint") {
    const value = entity as Constraint;
    return canonicalStringify({ id: value.id, enabled: value.enabled, strength: value.strength, kind: value.kind, scope: value.scope, rule: value.rule });
  }
  return null;
}

export function attentionProjectionChanged(entityType: EntityType, before: LifeOSEntity | null, after: LifeOSEntity | null): boolean {
  const previous = before ? attentionProjectionForEntity(entityType, before) : null;
  const next = after ? attentionProjectionForEntity(entityType, after) : null;
  if (previous === null && next === null) return false;
  return previous !== next;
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
    title: row.title,
    body: row.body,
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceOccurrenceKey: row.source_occurrence_key ?? undefined,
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
  return sql.exec<AttentionRow>(
    `SELECT id, dedupe_key, dominance_key, dominance_rank, kind, severity, status, title, body,
            source_type, source_id, source_occurrence_key, condition_hash, action_at, payload,
            first_detected_at, last_detected_at, activated_at, acknowledged_at, snoozed_until,
            resolved_at, updated_at, version
     FROM attention_items ${includeResolved ? "" : "WHERE status IN ('active', 'snoozed')"}
     ORDER BY CASE severity WHEN 'urgent' THEN 3 WHEN 'important' THEN 2 ELSE 1 END DESC,
              action_at IS NULL, action_at ASC, updated_at DESC, dedupe_key ASC LIMIT ?`,
    bounded,
  ).toArray().map(rowToAttention);
}

export function readAttentionItem(sql: SqlExecutorLike, id: string): AttentionItem | null {
  const row = sql.exec<AttentionRow>(
    `SELECT id, dedupe_key, dominance_key, dominance_rank, kind, severity, status, title, body,
            source_type, source_id, source_occurrence_key, condition_hash, action_at, payload,
            first_detected_at, last_detected_at, activated_at, acknowledged_at, snoozed_until,
            resolved_at, updated_at, version FROM attention_items WHERE id = ? LIMIT 1`,
    id,
  ).toArray()[0];
  return row ? rowToAttention(row) : null;
}

function rowToExecution(row: ExecutionRow): ExecutionRecord {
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

function loadEvaluationInput(storage: SchedulerStorage, now: string) {
  const entities = storage.sql.exec<EntityRow>("SELECT entity_type, id, payload, updated_at FROM entities ORDER BY entity_type, id").toArray();
  const tasks = entities.filter((row) => row.entity_type === "task").map((row) => JSON.parse(row.payload) as Task);
  const events = entities.filter((row) => row.entity_type === "event").map((row) => JSON.parse(row.payload) as Event);
  const projects = entities.filter((row) => row.entity_type === "project").map((row) => JSON.parse(row.payload) as Project);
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
  ).toArray().map(rowToExecution);
  const control = readAttentionControl(storage.sql);
  return {
    now,
    timezone: readPlanningPreferences(storage.sql).timezone,
    tasks,
    events,
    projects,
    relationships,
    activePlan: readActivePlan(storage.sql),
    executionRecords,
    planningControl: readPlanningControl(storage.sql),
    lastSeenPublishedRevision: control.lastSeenPublishedRevision,
  };
}

function shouldQueuePush(preferences: AttentionPreferences, item: AttentionItem): boolean {
  return preferences.pushEnabled &&
    preferences.pushKinds[item.kind] &&
    ATTENTION_SEVERITY_RANK[item.severity] >= ATTENTION_SEVERITY_RANK[preferences.pushMinimumSeverity] &&
    item.status === "active";
}

function queuePushDispatch(sql: SqlExecutorLike, item: AttentionItem, at: string): void {
  const notificationKey = `${item.id}:${item.conditionHash}:${item.severity}`;
  sql.exec(
    `INSERT OR IGNORE INTO push_dispatches
     (id, notification_key, attention_id, condition_hash, severity, status, attempt, not_before,
      created_at, updated_at, sent_at, error_code, local_day_key)
     VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?, NULL, NULL, NULL)`,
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

function persistCandidate(sql: SqlExecutorLike, candidate: AttentionCandidate, previous: AttentionItem | null, preferences: AttentionPreferences, at: string): AttentionItem {
  const nowMs = parseIso(at);
  const conditionChanged = previous ? previous.conditionHash !== candidate.conditionHash : true;
  const severityEscalated = previous ? ATTENTION_SEVERITY_RANK[candidate.severity] > ATTENTION_SEVERITY_RANK[previous.severity] : false;
  const snoozeActive = previous?.status === "snoozed" && previous.snoozedUntil && parseIso(previous.snoozedUntil) > nowMs;
  let status: AttentionItem["status"] = previous?.status ?? "active";
  let acknowledgedAt = previous?.acknowledgedAt;
  let snoozedUntil = previous?.snoozedUntil;
  let activatedAt = previous?.activatedAt ?? at;
  let version = previous?.version ?? 0;

  if (!previous || previous.status === "resolved" || conditionChanged || severityEscalated || (previous.status === "snoozed" && !snoozeActive)) {
    status = "active";
    acknowledgedAt = undefined;
    snoozedUntil = undefined;
    activatedAt = at;
    version += 1;
  }

  const item: AttentionItem = {
    ...candidate,
    id: previous?.id ?? `attention:${candidate.dedupeKey}`,
    status,
    firstDetectedAt: previous?.firstDetectedAt ?? at,
    lastDetectedAt: at,
    activatedAt,
    acknowledgedAt,
    snoozedUntil,
    resolvedAt: undefined,
    updatedAt: at,
    version: Math.max(1, version),
  };

  sql.exec(
    `INSERT INTO attention_items
     (id, dedupe_key, dominance_key, dominance_rank, kind, severity, status, title, body,
      source_type, source_id, source_occurrence_key, condition_hash, action_at, payload,
      first_detected_at, last_detected_at, activated_at, acknowledged_at, snoozed_until,
      resolved_at, updated_at, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
     ON CONFLICT (dedupe_key) DO UPDATE SET
       dominance_key = excluded.dominance_key, dominance_rank = excluded.dominance_rank,
       kind = excluded.kind, severity = excluded.severity, status = excluded.status,
       title = excluded.title, body = excluded.body, source_type = excluded.source_type,
       source_id = excluded.source_id, source_occurrence_key = excluded.source_occurrence_key,
       condition_hash = excluded.condition_hash, action_at = excluded.action_at, payload = excluded.payload,
       last_detected_at = excluded.last_detected_at, activated_at = excluded.activated_at,
       acknowledged_at = excluded.acknowledged_at, snoozed_until = excluded.snoozed_until,
       resolved_at = NULL, updated_at = excluded.updated_at, version = excluded.version`,
    item.id, item.dedupeKey, item.dominanceKey, item.dominanceRank, item.kind, item.severity, item.status,
    item.title, item.body, item.sourceType, item.sourceId, item.sourceOccurrenceKey ?? null,
    item.conditionHash, item.actionAt ?? null, JSON.stringify(item.payload), item.firstDetectedAt,
    item.lastDetectedAt, item.activatedAt, item.acknowledgedAt ?? null, item.snoozedUntil ?? null,
    item.updatedAt, item.version,
  );

  if (shouldQueuePush(preferences, item) && (!previous || previous.status === "resolved" || conditionChanged || severityEscalated || previous.status !== item.status)) {
    queuePushDispatch(sql, item, at);
  }
  return item;
}

function keepPlanChange(item: AttentionItem, observedRevision: number): boolean {
  if (item.kind !== "plan_changed" || item.status === "resolved") return false;
  const revision = typeof item.payload.publishedRevision === "number" ? item.payload.publishedRevision : 0;
  return revision === observedRevision;
}

function applyEvaluation(storage: SchedulerStorage, result: AttentionEvaluationResult, at: string): void {
  const preferences = readAttentionPreferences(storage.sql);
  const enabled = result.candidates.filter((candidate) => preferences.enabledKinds[candidate.kind]);
  storage.transaction(() => {
    const existing = readAttentionItems(storage.sql, true, 250);
    const byKey = new Map(existing.map((item) => [item.dedupeKey, item]));
    const activeKeys = new Set<string>();
    for (const candidate of enabled) {
      activeKeys.add(candidate.dedupeKey);
      persistCandidate(storage.sql, candidate, byKey.get(candidate.dedupeKey) ?? null, preferences, at);
    }

    for (const item of existing) {
      if (activeKeys.has(item.dedupeKey) || item.status === "resolved" || keepPlanChange(item, result.observedPublishedRevision)) continue;
      storage.sql.exec(
        "UPDATE attention_items SET status = 'resolved', resolved_at = ?, updated_at = ?, version = version + 1 WHERE id = ?",
        at,
        at,
        item.id,
      );
      storage.sql.exec(
        "UPDATE push_dispatches SET status = 'cancelled', updated_at = ?, error_code = 'attention_resolved' WHERE attention_id = ? AND status IN ('queued', 'retry', 'sending')",
        at,
        item.id,
      );
    }

    const current = readAttentionControl(storage.sql);
    writeAttentionControl(storage.sql, {
      ...current,
      status: "idle",
      pending: undefined,
      lastEvaluatedAt: at,
      nextEvaluationAt: result.nextEvaluationAt,
      lastSeenPublishedRevision: Math.max(current.lastSeenPublishedRevision, result.observedPublishedRevision),
      lastError: undefined,
    }, at);
  });
}

export function evaluatePersistedAttention(storage: SchedulerStorage, at: string): AttentionEvaluationResult {
  const input = loadEvaluationInput(storage, at);
  const result = evaluateAttentionCandidates(input);
  applyEvaluation(storage, result, at);
  return result;
}

export function processAttentionIfDue(storage: SchedulerStorage, at: string): AttentionEvaluationResult | null {
  const nowMs = parseIso(at);
  const control = readAttentionControl(storage.sql);
  const pendingDue = control.status === "queued" && control.pending && parseIso(control.pending.notBefore) <= nowMs;
  const thresholdDue = control.nextEvaluationAt && parseIso(control.nextEvaluationAt) <= nowMs;
  const snoozeDue = readAttentionItems(storage.sql, true, 250).some((item) => item.status === "snoozed" && item.snoozedUntil && parseIso(item.snoozedUntil) <= nowMs);
  if (!pendingDue && !thresholdDue && !snoozeDue) return null;
  try {
    return evaluatePersistedAttention(storage, at);
  } catch (error) {
    storage.transaction(() => {
      const current = readAttentionControl(storage.sql);
      writeAttentionControl(storage.sql, {
        ...current,
        status: "error",
        lastError: { message: error instanceof Error ? error.message : "Attention evaluation failed", at },
      }, at);
    });
    throw error;
  }
}

export function nextAttentionEvaluationAt(sql: SqlExecutorLike, at: string): string | undefined {
  const nowMs = parseIso(at);
  const control = readAttentionControl(sql);
  const candidates: number[] = [];
  if (control.status === "queued" && control.pending) candidates.push(parseIso(control.pending.notBefore));
  if (control.nextEvaluationAt) candidates.push(parseIso(control.nextEvaluationAt));
  for (const item of readAttentionItems(sql, true, 250)) {
    if (item.status === "snoozed" && item.snoozedUntil) candidates.push(parseIso(item.snoozedUntil));
  }
  const next = candidates.filter((value) => value > nowMs).sort((a, b) => a - b)[0];
  return next === undefined ? undefined : new Date(next).toISOString();
}

export function mutateAttentionItem(
  sql: SqlExecutorLike,
  id: string,
  action: "acknowledge" | "snooze",
  at: string,
  snoozeMinutes?: number,
): AttentionItem {
  const current = readAttentionItem(sql, id);
  if (!current) throw new Error("attention_not_found");
  if (current.status === "resolved") return current;
  if (action === "acknowledge") {
    sql.exec(
      `UPDATE attention_items SET status = 'acknowledged', acknowledged_at = ?, snoozed_until = NULL,
       updated_at = ?, version = version + 1 WHERE id = ?`,
      at, at, id,
    );
  } else {
    const preferences = readAttentionPreferences(sql);
    const minutes = Number.isInteger(snoozeMinutes) ? Math.max(5, Math.min(24 * 60, snoozeMinutes!)) : preferences.defaultSnoozeMinutes;
    const until = new Date(parseIso(at) + minutes * 60_000).toISOString();
    sql.exec(
      `UPDATE attention_items SET status = 'snoozed', snoozed_until = ?, acknowledged_at = NULL,
       updated_at = ?, version = version + 1 WHERE id = ?`,
      until, at, id,
    );
  }
  sql.exec(
    "UPDATE push_dispatches SET status = 'cancelled', updated_at = ?, error_code = 'user_suppressed' WHERE attention_id = ? AND status IN ('queued', 'retry', 'sending')",
    at,
    id,
  );
  return readAttentionItem(sql, id)!;
}

function rowToSubscription(row: SubscriptionRow): PushSubscriptionRecord {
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
  return sql.exec<SubscriptionRow>(
    `SELECT id, endpoint, p256dh, auth, device_label, created_at, updated_at, last_success_at,
            last_failure_at, failure_count, disabled_at FROM push_subscriptions
     WHERE disabled_at IS NULL ORDER BY created_at, id`,
  ).toArray().map(rowToSubscription);
}

export function upsertPushSubscription(
  sql: SqlExecutorLike,
  input: { endpoint: string; p256dh: string; auth: string; deviceLabel?: string },
  at: string,
): PushSubscriptionRecord {
  if (!input.endpoint.startsWith("https://") || !input.p256dh || !input.auth) throw new Error("invalid_push_subscription");
  const id = `push-sub:${input.endpoint}`;
  sql.exec(
    `INSERT INTO push_subscriptions
     (id, endpoint, p256dh, auth, device_label, created_at, updated_at, last_success_at,
      last_failure_at, failure_count, disabled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, NULL)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth,
       device_label = excluded.device_label, updated_at = excluded.updated_at, disabled_at = NULL`,
    id, input.endpoint, input.p256dh, input.auth, input.deviceLabel ?? null, at, at,
  );
  return listPushSubscriptions(sql).find((subscription) => subscription.endpoint === input.endpoint)!;
}

export function disablePushSubscription(sql: SqlExecutorLike, endpoint: string, at: string): void {
  sql.exec("UPDATE push_subscriptions SET disabled_at = ?, updated_at = ? WHERE endpoint = ?", at, at, endpoint);
}
