import type {
  EntityRelationship,
  EntityType,
  Event,
  ExecutionRecord,
  LifeOSEntity,
  Project,
  Task,
} from "@lifeos/core";
import { canonicalStringify } from "@lifeos/scheduler";
import {
  planningStatusView,
  readPlanningControl,
} from "../automatic-replanning";
import {
  readActivePlan,
  readPlanningPreferences,
  type SchedulerStorage,
} from "../plan-orchestration";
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
  type AttentionStatus,
  type PushSubscriptionRecord,
} from "./types";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface SystemStateRow extends Record<string, SqlScalar> {
  payload: string;
}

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
  severity: AttentionItem["severity"];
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

interface DeliveryRow extends Record<string, SqlScalar> {
  notification_key: string;
}

interface CountRow extends Record<string, SqlScalar> {
  count: number;
}

interface TimeRow extends Record<string, SqlScalar> {
  value: string | null;
}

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

function defaultControl(): AttentionControlState {
  return {
    version: 1,
    attentionStateVersion: 0,
    status: "idle",
    lastSeenPublishedRevision: 0,
  };
}

function isClock(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function cloneKindMap(
  input: Partial<Record<AttentionKind, unknown>> | undefined,
  fallback: Record<AttentionKind, boolean>,
): Record<AttentionKind, boolean> {
  return Object.fromEntries(
    ATTENTION_KINDS.map((kind) => [kind, typeof input?.[kind] === "boolean" ? input[kind] : fallback[kind]]),
  ) as Record<AttentionKind, boolean>;
}

export function readAttentionPreferences(sql: SqlExecutorLike): AttentionPreferences {
  const row = sql
    .exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = ? LIMIT 1",
      ATTENTION_PREFERENCES_NAMESPACE,
    )
    .toArray()[0];
  if (!row) return structuredClone(DEFAULT_ATTENTION_PREFERENCES);
  try {
    const parsed = JSON.parse(row.payload) as Partial<AttentionPreferences>;
    return {
      version: 1,
      inAppEnabled: typeof parsed.inAppEnabled === "boolean" ? parsed.inAppEnabled : DEFAULT_ATTENTION_PREFERENCES.inAppEnabled,
      enabledKinds: cloneKindMap(parsed.enabledKinds, DEFAULT_ATTENTION_PREFERENCES.enabledKinds),
      pushEnabled: typeof parsed.pushEnabled === "boolean" ? parsed.pushEnabled : DEFAULT_ATTENTION_PREFERENCES.pushEnabled,
      pushKinds: cloneKindMap(parsed.pushKinds, DEFAULT_ATTENTION_PREFERENCES.pushKinds),
      pushMinimumSeverity: ["info", "important", "urgent"].includes(parsed.pushMinimumSeverity ?? "")
        ? parsed.pushMinimumSeverity!
        : DEFAULT_ATTENTION_PREFERENCES.pushMinimumSeverity,
      quietHours: {
        enabled: typeof parsed.quietHours?.enabled === "boolean" ? parsed.quietHours.enabled : DEFAULT_ATTENTION_PREFERENCES.quietHours.enabled,
        start: isClock(parsed.quietHours?.start) ? parsed.quietHours.start : DEFAULT_ATTENTION_PREFERENCES.quietHours.start,
        end: isClock(parsed.quietHours?.end) ? parsed.quietHours.end : DEFAULT_ATTENTION_PREFERENCES.quietHours.end,
      },
      maxPushPerLocalDay: Number.isInteger(parsed.maxPushPerLocalDay) && parsed.maxPushPerLocalDay! >= 0 && parsed.maxPushPerLocalDay! <= 24
        ? parsed.maxPushPerLocalDay!
        : DEFAULT_ATTENTION_PREFERENCES.maxPushPerLocalDay,
      defaultSnoozeMinutes: Number.isInteger(parsed.defaultSnoozeMinutes) && parsed.defaultSnoozeMinutes! >= 5 && parsed.defaultSnoozeMinutes! <= 10_080
        ? parsed.defaultSnoozeMinutes!
        : DEFAULT_ATTENTION_PREFERENCES.defaultSnoozeMinutes,
    };
  } catch {
    return structuredClone(DEFAULT_ATTENTION_PREFERENCES);
  }
}

export function updateAttentionPreferences(
  sql: SqlExecutorLike,
  input: unknown,
  at: string,
): AttentionPreferences {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Attention preferences must be an object");
  }
  const patch = input as Record<string, unknown>;
  const current = readAttentionPreferences(sql);
  const allowed = new Set([
    "inAppEnabled",
    "enabledKinds",
    "pushEnabled",
    "pushKinds",
    "pushMinimumSeverity",
    "quietHours",
    "maxPushPerLocalDay",
    "defaultSnoozeMinutes",
  ]);
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) throw new TypeError(`Unsupported attention preference: ${key}`);
  }

  const candidate = readAttentionPreferencesFromObject({ ...current, ...patch });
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

function readAttentionPreferencesFromObject(value: Partial<AttentionPreferences>): AttentionPreferences {
  if (typeof value.inAppEnabled !== "boolean" || typeof value.pushEnabled !== "boolean") {
    throw new TypeError("Attention enablement preferences must be boolean");
  }
  if (!["info", "important", "urgent"].includes(value.pushMinimumSeverity ?? "")) {
    throw new TypeError("pushMinimumSeverity is invalid");
  }
  if (!value.quietHours || typeof value.quietHours.enabled !== "boolean" || !isClock(value.quietHours.start) || !isClock(value.quietHours.end)) {
    throw new TypeError("quietHours is invalid");
  }
  if (!Number.isInteger(value.maxPushPerLocalDay) || value.maxPushPerLocalDay! < 0 || value.maxPushPerLocalDay! > 24) {
    throw new TypeError("maxPushPerLocalDay must be between 0 and 24");
  }
  if (!Number.isInteger(value.defaultSnoozeMinutes) || value.defaultSnoozeMinutes! < 5 || value.defaultSnoozeMinutes! > 10_080) {
    throw new TypeError("defaultSnoozeMinutes must be between 5 and 10080");
  }
  const enabledRaw = value.enabledKinds as Partial<Record<AttentionKind, unknown>> | undefined;
  const pushRaw = value.pushKinds as Partial<Record<AttentionKind, unknown>> | undefined;
  for (const kind of ATTENTION_KINDS) {
    if (enabledRaw?.[kind] !== undefined && typeof enabledRaw[kind] !== "boolean") throw new TypeError(`enabledKinds.${kind} must be boolean`);
    if (pushRaw?.[kind] !== undefined && typeof pushRaw[kind] !== "boolean") throw new TypeError(`pushKinds.${kind} must be boolean`);
  }
  return {
    version: 1,
    inAppEnabled: value.inAppEnabled,
    enabledKinds: cloneKindMap(enabledRaw, DEFAULT_ATTENTION_PREFERENCES.enabledKinds),
    pushEnabled: value.pushEnabled,
    pushKinds: cloneKindMap(pushRaw, DEFAULT_ATTENTION_PREFERENCES.pushKinds),
    pushMinimumSeverity: value.pushMinimumSeverity!,
    quietHours: { ...value.quietHours },
    maxPushPerLocalDay: value.maxPushPerLocalDay!,
    defaultSnoozeMinutes: value.defaultSnoozeMinutes!,
  };
}

export function readAttentionControl(sql: SqlExecutorLike): AttentionControlState {
  const row = sql
    .exec<SystemStateRow>(
      "SELECT payload FROM system_state WHERE namespace = ? LIMIT 1",
      ATTENTION_CONTROL_NAMESPACE,
    )
    .toArray()[0];
  if (!row) return defaultControl();
  try {
    const parsed = JSON.parse(row.payload) as Partial<AttentionControlState>;
    return {
      version: 1,
      attentionStateVersion: Number.isInteger(parsed.attentionStateVersion) ? parsed.attentionStateVersion! : 0,
      status: parsed.status ?? "idle",
      pending: parsed.pending,
      lastEvaluatedAt: parsed.lastEvaluatedAt,
      nextEvaluationAt: parsed.nextEvaluationAt,
      lastSeenPublishedRevision: Number.isInteger(parsed.lastSeenPublishedRevision) ? parsed.lastSeenPublishedRevision! : 0,
      lastError: parsed.lastError,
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

export function enqueueAttentionEvaluation(
  sql: SqlExecutorLike,
  reason: string,
  at: string,
  immediate = false,
): AttentionControlState {
  const nowMs = validMs(at);
  const current = readAttentionControl(sql);
  const version = current.attentionStateVersion + 1;
  const firstTriggerAt = current.pending?.firstTriggerAt ?? at;
  const firstMs = validMs(firstTriggerAt);
  const notBeforeMs = immediate
    ? nowMs
    : Math.min(nowMs + ATTENTION_QUIET_DEBOUNCE_MS, firstMs + ATTENTION_MAX_COALESCING_MS);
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
  return null;
}

export function attentionProjectionChanged(
  entityType: EntityType,
  previous: LifeOSEntity | null,
  next: LifeOSEntity | null,
): boolean {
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

export function readAttentionItems(sql: SqlExecutorLike, includeResolved = false): AttentionItem[] {
  const where = includeResolved ? "" : "WHERE status != 'resolved'";
  return sql
    .exec<AttentionRow>(
      `SELECT id, dedupe_key, dominance_key, dominance_rank, kind, severity, status,
              source_type, source_id, source_occurrence_key, title, body, condition_hash,
              action_at, payload, first_detected_at, last_detected_at, activated_at,
              acknowledged_at, snoozed_until, resolved_at, updated_at, version
       FROM attention_items ${where}
       ORDER BY CASE severity WHEN 'urgent' THEN 3 WHEN 'important' THEN 2 ELSE 1 END DESC,
                COALESCE(action_at, '9999-12-31T23:59:59.999Z') ASC,
                first_detected_at ASC, id ASC`,
    )
    .toArray()
    .map(rowToAttention);
}

function writeCandidate(
  sql: SqlExecutorLike,
  existing: AttentionItem | null,
  candidate: AttentionCandidate,
  now: string,
): AttentionItem {
  const nowMs = validMs(now);
  let status: AttentionStatus = existing?.status ?? "active";
  let acknowledgedAt = existing?.acknowledgedAt;
  let snoozedUntil = existing?.snoozedUntil;
  let resolvedAt = existing?.resolvedAt;
  let activatedAt = existing?.activatedAt ?? now;

  if (!existing || existing.status === "resolved" || existing.conditionHash !== candidate.conditionHash) {
    status = "active";
    acknowledgedAt = undefined;
    snoozedUntil = undefined;
    resolvedAt = undefined;
    activatedAt = now;
  } else if (status === "snoozed" && snoozedUntil && validMs(snoozedUntil) <= nowMs) {
    status = "active";
    snoozedUntil = undefined;
    activatedAt = now;
  }

  const id = existing?.id ?? crypto.randomUUID();
  const firstDetectedAt = existing?.firstDetectedAt ?? now;
  const version = existing ? existing.version + 1 : 1;
  sql.exec(
    `INSERT INTO attention_items (
      id, dedupe_key, dominance_key, dominance_rank, kind, severity, status,
      source_type, source_id, source_occurrence_key, title, body, condition_hash,
      action_at, payload, first_detected_at, last_detected_at, activated_at,
      acknowledged_at, snoozed_until, resolved_at, updated_at, version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (dedupe_key) DO UPDATE SET
      dominance_key = excluded.dominance_key,
      dominance_rank = excluded.dominance_rank,
      kind = excluded.kind,
      severity = excluded.severity,
      status = excluded.status,
      source_type = excluded.source_type,
      source_id = excluded.source_id,
      source_occurrence_key = excluded.source_occurrence_key,
      title = excluded.title,
      body = excluded.body,
      condition_hash = excluded.condition_hash,
      action_at = excluded.action_at,
      payload = excluded.payload,
      last_detected_at = excluded.last_detected_at,
      activated_at = excluded.activated_at,
      acknowledged_at = excluded.acknowledged_at,
      snoozed_until = excluded.snoozed_until,
      resolved_at = excluded.resolved_at,
      updated_at = excluded.updated_at,
      version = excluded.version`,
    id,
    candidate.dedupeKey,
    candidate.dominanceKey,
    candidate.dominanceRank,
    candidate.kind,
    candidate.severity,
    status,
    candidate.sourceType,
    candidate.sourceId,
    candidate.sourceOccurrenceKey ?? null,
    candidate.title,
    candidate.body,
    candidate.conditionHash,
    candidate.actionAt ?? null,
    JSON.stringify(candidate.payload),
    firstDetectedAt,
    now,
    activatedAt,
    acknowledgedAt ?? null,
    snoozedUntil ?? null,
    resolvedAt ?? null,
    now,
    version,
  );
  return {
    ...candidate,
    id,
    status,
    firstDetectedAt,
    lastDetectedAt: now,
    activatedAt,
    acknowledgedAt,
    snoozedUntil,
    resolvedAt,
    updatedAt: now,
    version,
  };
}

function reconcileCandidates(
  sql: SqlExecutorLike,
  candidates: AttentionCandidate[],
  preferences: AttentionPreferences,
  now: string,
): AttentionItem[] {
  const existing = readAttentionItems(sql, true);
  const existingByKey = new Map(existing.map((item) => [item.dedupeKey, item]));
  const desired = new Map(
    candidates
      .filter((candidate) => preferences.enabledKinds[candidate.kind])
      .map((candidate) => [candidate.dedupeKey, candidate]),
  );
  const updated: AttentionItem[] = [];

  for (const candidate of desired.values()) {
    updated.push(writeCandidate(sql, existingByKey.get(candidate.dedupeKey) ?? null, candidate, now));
  }
  for (const item of existing) {
    if (desired.has(item.dedupeKey) || item.status === "resolved") continue;
    sql.exec(
      `UPDATE attention_items
       SET status = 'resolved', resolved_at = ?, updated_at = ?, version = version + 1
       WHERE id = ?`,
      now,
      now,
      item.id,
    );
  }
  return updated;
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();
function localFormatter(timezone: string): Intl.DateTimeFormat {
  let value = formatterCache.get(timezone);
  if (!value) {
    value = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timezone, value);
  }
  return value;
}

function localPartsAt(instant: number, timezone: string): LocalParts {
  const values: Record<string, string> = {};
  for (const part of localFormatter(timezone).formatToParts(new Date(instant))) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year), month: Number(values.month), day: Number(values.day),
    hour: Number(values.hour), minute: Number(values.minute), second: Number(values.second),
  };
}

function offsetAt(instant: number, timezone: string): number {
  const parts = localPartsAt(instant, timezone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(instant / 1000) * 1000;
}

function localDateTimeToInstant(date: string, clock: string, timezone: string): number {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = clock.split(":").map(Number) as [number, number];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const offsets = new Set([offsetAt(wall, timezone), offsetAt(wall - 12 * 60 * 60 * 1000, timezone), offsetAt(wall + 12 * 60 * 60 * 1000, timezone)]);
  for (const offset of offsets) {
    const candidate = wall - offset;
    const parts = localPartsAt(candidate, timezone);
    if (parts.year === year && parts.month === month && parts.day === day && parts.hour === hour && parts.minute === minute) return candidate;
  }
  for (let delta = 1; delta <= 180; delta += 1) {
    const shifted = new Date(wall + delta * 60_000);
    const shiftedDate = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-${String(shifted.getUTCDate()).padStart(2, "0")}`;
    const shiftedClock = `${String(shifted.getUTCHours()).padStart(2, "0")}:${String(shifted.getUTCMinutes()).padStart(2, "0")}`;
    if (shiftedDate !== date || shiftedClock === clock) continue;
    try {
      return localDateTimeToInstant(shiftedDate, shiftedClock, timezone);
    } catch {
      // continue through a DST gap
    }
  }
  throw new RangeError(`Could not resolve ${date} ${clock} in ${timezone}`);
}

function dateKeyAt(instant: number, timezone: string): string {
  const parts = localPartsAt(instant, timezone);
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

function clockAt(instant: number, timezone: string): string {
  const parts = localPartsAt(instant, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function quietEndAt(nowMs: number, timezone: string, preferences: AttentionPreferences): number | null {
  if (!preferences.quietHours.enabled) return null;
  const { start, end } = preferences.quietHours;
  const clock = clockAt(nowMs, timezone);
  const date = dateKeyAt(nowMs, timezone);
  const overnight = start >= end;
  const quiet = overnight ? clock >= start || clock < end : clock >= start && clock < end;
  if (!quiet) return null;
  const endDate = overnight && clock >= start ? addDays(date, 1) : date;
  return localDateTimeToInstant(endDate, end, timezone);
}

function localDayBounds(nowMs: number, timezone: string): { start: string; end: string } {
  const date = dateKeyAt(nowMs, timezone);
  const next = addDays(date, 1);
  return {
    start: new Date(localDateTimeToInstant(date, "00:00", timezone)).toISOString(),
    end: new Date(localDateTimeToInstant(next, "00:00", timezone)).toISOString(),
  };
}

function subscriptionFromRow(row: PushSubscriptionRow): PushSubscriptionRecord {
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
    `SELECT id, endpoint, p256dh, auth, device_label, created_at, updated_at,
            last_success_at, last_failure_at, failure_count, disabled_at
     FROM push_subscriptions ORDER BY created_at ASC, id ASC`,
  ).toArray().map(subscriptionFromRow);
}

export function upsertPushSubscription(sql: SqlExecutorLike, input: unknown, at: string): PushSubscriptionRecord {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Push subscription must be an object");
  const value = input as Record<string, unknown>;
  if (typeof value.endpoint !== "string" || !/^https:\/\//.test(value.endpoint) || value.endpoint.length > 2048) throw new TypeError("Push subscription endpoint is invalid");
  const keys = value.keys;
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) throw new TypeError("Push subscription keys are required");
  const keyValue = keys as Record<string, unknown>;
  if (typeof keyValue.p256dh !== "string" || keyValue.p256dh.length < 20 || typeof keyValue.auth !== "string" || keyValue.auth.length < 8) {
    throw new TypeError("Push subscription keys are invalid");
  }
  const deviceLabel = typeof value.deviceLabel === "string" ? value.deviceLabel.slice(0, 120) : undefined;
  const existing = sql.exec<PushSubscriptionRow>(
    `SELECT id, endpoint, p256dh, auth, device_label, created_at, updated_at,
            last_success_at, last_failure_at, failure_count, disabled_at
     FROM push_subscriptions WHERE endpoint = ? LIMIT 1`, value.endpoint,
  ).toArray()[0];
  const id = existing?.id ?? crypto.randomUUID();
  const createdAt = existing?.created_at ?? at;
  sql.exec(
    `INSERT INTO push_subscriptions
       (id, endpoint, p256dh, auth, device_label, created_at, updated_at, failure_count, disabled_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL)
     ON CONFLICT(endpoint) DO UPDATE SET
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       device_label = excluded.device_label,
       updated_at = excluded.updated_at,
       failure_count = 0,
       disabled_at = NULL`,
    id, value.endpoint, keyValue.p256dh, keyValue.auth, deviceLabel ?? null, createdAt, at,
  );
  return listPushSubscriptions(sql).find((subscription) => subscription.id === id)!;
}

export function deletePushSubscription(sql: SqlExecutorLike, subscriptionId: string, at: string): boolean {
  const row = sql.exec<CountRow>("SELECT COUNT(*) AS count FROM push_subscriptions WHERE id = ?", subscriptionId).one();
  if (row.count === 0) return false;
  sql.exec("UPDATE push_subscriptions SET disabled_at = ?, updated_at = ? WHERE id = ?", at, at, subscriptionId);
  return true;
}

function queuePushDeliveries(
  sql: SqlExecutorLike,
  items: AttentionItem[],
  preferences: AttentionPreferences,
  timezone: string,
  now: string,
): string | undefined {
  if (!preferences.pushEnabled || preferences.maxPushPerLocalDay === 0) return undefined;
  const subscriptions = listPushSubscriptions(sql).filter((subscription) => !subscription.disabledAt);
  if (subscriptions.length === 0) return undefined;
  const nowMs = validMs(now);
  const quietEnd = quietEndAt(nowMs, timezone, preferences);
  const bounds = localDayBounds(nowMs, timezone);
  const sent = sql.exec<CountRow>(
    `SELECT COUNT(DISTINCT attention_id) AS count FROM push_deliveries
     WHERE status = 'sent' AND sent_at >= ? AND sent_at < ?`,
    bounds.start, bounds.end,
  ).one().count;
  let remaining = Math.max(0, preferences.maxPushPerLocalDay - sent);
  let budgetDeferred = false;
  const eligible = items
    .filter((item) =>
      item.status === "active" &&
      preferences.pushKinds[item.kind] &&
      ATTENTION_SEVERITY_RANK[item.severity] >= ATTENTION_SEVERITY_RANK[preferences.pushMinimumSeverity],
    )
    .sort((a, b) =>
      ATTENTION_SEVERITY_RANK[b.severity] - ATTENTION_SEVERITY_RANK[a.severity] ||
      (a.actionAt ?? "9999").localeCompare(b.actionAt ?? "9999") ||
      a.id.localeCompare(b.id),
    );

  for (const item of eligible) {
    let hasNewDelivery = false;
    const missing: PushSubscriptionRecord[] = [];
    for (const subscription of subscriptions) {
      const key = `${item.id}:${item.conditionHash}:${subscription.id}`;
      const exists = sql.exec<DeliveryRow>(
        "SELECT notification_key FROM push_deliveries WHERE notification_key = ? LIMIT 1", key,
      ).toArray()[0];
      if (!exists) missing.push(subscription);
    }
    if (missing.length === 0) continue;
    if (remaining <= 0) {
      budgetDeferred = true;
      continue;
    }
    for (const subscription of missing) {
      const notificationKey = `${item.id}:${item.conditionHash}:${subscription.id}`;
      sql.exec(
        `INSERT INTO push_deliveries
         (id, notification_key, attention_id, subscription_id, condition_hash, status, attempt,
          not_before, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?)`,
        crypto.randomUUID(), notificationKey, item.id, subscription.id, item.conditionHash,
        new Date(quietEnd ?? nowMs).toISOString(), now, now,
      );
      hasNewDelivery = true;
    }
    if (hasNewDelivery) remaining -= 1;
  }
  return budgetDeferred ? bounds.end : undefined;
}

function executionFromRow(row: ExecutionRow): ExecutionRecord {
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

function loadEvaluationInput(sql: SqlExecutorLike, now: string, lastSeenPublishedRevision: number) {
  const tasks: Task[] = [];
  const events: Event[] = [];
  const projects: Project[] = [];
  for (const row of sql.exec<EntityRow>(
    "SELECT entity_type, payload FROM entities WHERE entity_type IN ('task', 'event', 'project') ORDER BY entity_type, id",
  )) {
    const entity = JSON.parse(row.payload) as LifeOSEntity;
    if (row.entity_type === "task") tasks.push(entity as Task);
    if (row.entity_type === "event") events.push(entity as Event);
    if (row.entity_type === "project") projects.push(entity as Project);
  }
  const relationships = sql.exec<RelationshipRow>(
    `SELECT id, relationship_type, from_type, from_id, to_type, to_id, role, created_at
     FROM relationships ORDER BY id`,
  ).toArray().map((row): EntityRelationship => ({
    id: row.id,
    type: row.relationship_type,
    from: { entityType: row.from_type, entityId: row.from_id },
    to: { entityType: row.to_type, entityId: row.to_id },
    role: row.role ?? undefined,
    createdAt: row.created_at,
  }));
  const executionRecords = sql.exec<ExecutionRow>(
    `SELECT id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
            status, actual_minutes, metrics, recorded_at, source
     FROM execution_history ORDER BY recorded_at ASC, id ASC`,
  ).toArray().map(executionFromRow);
  const planningPreferences = readPlanningPreferences(sql);
  return {
    now,
    timezone: planningPreferences.timezone,
    tasks,
    events,
    projects,
    relationships,
    activePlan: readActivePlan(sql),
    executionRecords,
    planningControl: readPlanningControl(sql),
    lastSeenPublishedRevision,
  };
}

function earliestSnooze(sql: SqlExecutorLike, now: string): string | undefined {
  const row = sql.exec<TimeRow>(
    `SELECT MIN(snoozed_until) AS value FROM attention_items
     WHERE status = 'snoozed' AND snoozed_until > ?`, now,
  ).one();
  return row.value ?? undefined;
}

function earliest(values: Array<string | undefined>): string | undefined {
  const valid = values.filter((value): value is string => Boolean(value)).sort();
  return valid[0];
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
  if (!pendingDue && !thresholdDue) {
    return {
      status: before.pending || before.nextEvaluationAt ? "deferred" : "idle",
      scheduleAt: earliest([before.pending?.notBefore, before.nextEvaluationAt, earliestSnooze(storage.sql, now)]),
      items: readAttentionItems(storage.sql),
      control: before,
    };
  }

  try {
    const result = evaluateAttentionCandidates(loadEvaluationInput(storage.sql, now, before.lastSeenPublishedRevision));
    let control = before;
    storage.transaction(() => {
      const latest = readAttentionControl(storage.sql);
      if (before.pending && latest.attentionStateVersion !== before.attentionStateVersion) {
        return;
      }
      const preferences = readAttentionPreferences(storage.sql);
      const items = reconcileCandidates(storage.sql, result.candidates, preferences, now);
      const timezone = readPlanningPreferences(storage.sql).timezone;
      const budgetRetryAt = queuePushDeliveries(storage.sql, items, preferences, timezone, now);
      control = {
        ...latest,
        status: "idle",
        pending: undefined,
        lastEvaluatedAt: now,
        nextEvaluationAt: earliest([result.nextEvaluationAt, budgetRetryAt, earliestSnooze(storage.sql, now)]),
        lastSeenPublishedRevision: Math.max(latest.lastSeenPublishedRevision, result.observedPublishedRevision),
        lastError: undefined,
      };
      writeAttentionControl(storage.sql, control, now);
    });
    return {
      status: "evaluated",
      scheduleAt: nextAttentionWakeAt(storage.sql),
      items: readAttentionItems(storage.sql),
      control,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Attention evaluation failed";
    const retryAt = new Date(nowMs + 5 * 60_000).toISOString();
    const latest = readAttentionControl(storage.sql);
    const control: AttentionControlState = {
      ...latest,
      status: "error",
      nextEvaluationAt: retryAt,
      lastError: { message, at: now },
    };
    storage.transaction(() => writeAttentionControl(storage.sql, control, now));
    return { status: "error", scheduleAt: retryAt, items: readAttentionItems(storage.sql), control };
  }
}

export function applyAttentionAction(
  sql: SqlExecutorLike,
  input: unknown,
  at: string,
): AttentionItem {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Attention action must be an object");
  const value = input as Record<string, unknown>;
  if (typeof value.attentionId !== "string") throw new TypeError("attentionId is required");
  if (!["acknowledge", "snooze", "unsnooze"].includes(String(value.action))) throw new TypeError("Attention action is invalid");
  const existing = readAttentionItems(sql, true).find((item) => item.id === value.attentionId);
  if (!existing) throw new RangeError("Attention item was not found");
  if (existing.status === "resolved") throw new RangeError("Resolved attention cannot be changed");

  if (value.action === "acknowledge") {
    if (existing.status !== "acknowledged") {
      sql.exec(
        `UPDATE attention_items SET status = 'acknowledged', acknowledged_at = ?, snoozed_until = NULL,
         updated_at = ?, version = version + 1 WHERE id = ?`,
        at, at, existing.id,
      );
    }
  } else if (value.action === "snooze") {
    const preferences = readAttentionPreferences(sql);
    const minutes = value.minutes === undefined ? preferences.defaultSnoozeMinutes : Number(value.minutes);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 10_080) throw new TypeError("Snooze minutes must be between 5 and 10080");
    const until = new Date(validMs(at) + minutes * 60_000).toISOString();
    sql.exec(
      `UPDATE attention_items SET status = 'snoozed', snoozed_until = ?, acknowledged_at = NULL,
       updated_at = ?, version = version + 1 WHERE id = ?`,
      until, at, existing.id,
    );
  } else {
    sql.exec(
      `UPDATE attention_items SET status = 'active', snoozed_until = NULL, acknowledged_at = NULL,
       activated_at = ?, updated_at = ?, version = version + 1 WHERE id = ?`,
      at, at, existing.id,
    );
  }
  return readAttentionItems(sql, true).find((item) => item.id === existing.id)!;
}

export function nextAttentionWakeAt(sql: SqlExecutorLike): string | undefined {
  const control = readAttentionControl(sql);
  const delivery = sql.exec<TimeRow>(
    `SELECT MIN(not_before) AS value FROM push_deliveries
     WHERE status IN ('queued', 'retry')`,
  ).one().value ?? undefined;
  return earliest([
    control.pending?.notBefore,
    control.nextEvaluationAt,
    earliestSnooze(sql, new Date(0).toISOString()),
    delivery,
  ]);
}

export function nextUnifiedWakeAt(sql: SqlExecutorLike): string | undefined {
  return earliest([planningStatusView(sql).pending?.notBefore, nextAttentionWakeAt(sql)]);
}

export function attentionStatusResponse(sql: SqlExecutorLike): {
  items: AttentionItem[];
  control: AttentionControlState;
  preferences: AttentionPreferences;
} {
  const preferences = readAttentionPreferences(sql);
  return {
    items: preferences.inAppEnabled ? readAttentionItems(sql) : [],
    control: readAttentionControl(sql),
    preferences,
  };
}
