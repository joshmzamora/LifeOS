import type { SchedulerStorage } from "../plan-orchestration";
import { readPlanningPreferences } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";
import {
  readAttentionItems,
  readAttentionPreferences,
  listPushSubscriptions,
} from "./orchestration";
import {
  ATTENTION_SEVERITY_RANK,
  type AttentionItem,
  type AttentionKind,
  type AttentionSeverity,
  type PushDispatchRecord,
  type PushSubscriptionRecord,
} from "./types";
import { sendWebPush, type WebPushConfig, type WebPushResult } from "./web-push";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface DispatchRow extends Record<string, SqlScalar> {
  id: string;
  notification_key: string;
  attention_id: string;
  condition_hash: string;
  severity: AttentionSeverity;
  status: PushDispatchRecord["status"];
  attempt: number;
  not_before: string;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  error_code: string | null;
  local_day_key: string | null;
}

interface DeliveryRow extends Record<string, SqlScalar> {
  status: string;
}

interface CountRow extends Record<string, SqlScalar> {
  count: number;
}

interface TimeRow extends Record<string, SqlScalar> {
  value: string | null;
}

export interface PushRuntimeEnv {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_JWK?: string;
  VAPID_SUBJECT?: string;
  PUSH_TTL_SECONDS?: string;
}

export type WebPushSender = (
  subscription: PushSubscriptionRecord,
  item: AttentionItem,
  config: WebPushConfig,
  now: string,
) => Promise<WebPushResult>;

export const PUSH_RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 3_600_000] as const;
const PUSH_CONFIG_RETRY_MS = 3_600_000;
const SEND_LEASE_MS = 2 * 60_000;
const MAX_DISPATCHES_PER_WAKE = 8;

function validMs(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new RangeError("Push timestamp is invalid");
  return parsed;
}

function dispatchFromRow(row: DispatchRow): PushDispatchRecord {
  return {
    id: row.id,
    notificationKey: row.notification_key,
    attentionId: row.attention_id,
    conditionHash: row.condition_hash,
    severity: row.severity,
    status: row.status,
    attempt: row.attempt,
    notBefore: row.not_before,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sentAt: row.sent_at ?? undefined,
    errorCode: row.error_code ?? undefined,
    localDayKey: row.local_day_key ?? undefined,
  };
}

function dueDispatches(sql: SqlExecutorLike, now: string): PushDispatchRecord[] {
  return sql.exec<DispatchRow>(
    `SELECT id, notification_key, attention_id, condition_hash, severity, status, attempt,
            not_before, created_at, updated_at, sent_at, error_code, local_day_key
     FROM push_dispatches
     WHERE status IN ('queued', 'retry', 'sending') AND not_before <= ?
     ORDER BY not_before ASC, id ASC LIMIT ${MAX_DISPATCHES_PER_WAKE}`,
    now,
  ).toArray().map(dispatchFromRow);
}

function readDispatch(sql: SqlExecutorLike, id: string): PushDispatchRecord | null {
  const row = sql.exec<DispatchRow>(
    `SELECT id, notification_key, attention_id, condition_hash, severity, status, attempt,
            not_before, created_at, updated_at, sent_at, error_code, local_day_key
     FROM push_dispatches WHERE id = ? LIMIT 1`,
    id,
  ).toArray()[0];
  return row ? dispatchFromRow(row) : null;
}

function readAttention(sql: SqlExecutorLike, id: string): AttentionItem | null {
  return readAttentionItems(sql, true).find((item) => item.id === id) ?? null;
}

function localParts(at: string, timezone: string): { dayKey: string; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(at));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    dayKey: `${values.year}-${values.month}-${values.day}`,
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

function clockMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours! * 60 + minutes!;
}

function isQuiet(sql: SqlExecutorLike, at: string): boolean {
  const preferences = readAttentionPreferences(sql);
  if (!preferences.quietHours.enabled) return false;
  const local = localParts(at, readPlanningPreferences(sql).timezone);
  const start = clockMinutes(preferences.quietHours.start);
  const end = clockMinutes(preferences.quietHours.end);
  if (start === end) return false;
  return start < end
    ? local.minute >= start && local.minute < end
    : local.minute >= start || local.minute < end;
}

function quietEnd(sql: SqlExecutorLike, at: string): string {
  const start = validMs(at);
  let previousQuiet = true;
  for (let minute = 1; minute <= 26 * 60; minute += 1) {
    const candidate = new Date(start + minute * 60_000).toISOString();
    const quiet = isQuiet(sql, candidate);
    if (previousQuiet && !quiet) return candidate;
    previousQuiet = quiet;
  }
  return new Date(start + 24 * 60 * 60_000).toISOString();
}

function sentToday(sql: SqlExecutorLike, at: string): number {
  const dayKey = localParts(at, readPlanningPreferences(sql).timezone).dayKey;
  return sql.exec<CountRow>(
    "SELECT COUNT(*) AS count FROM push_dispatches WHERE status = 'sent' AND local_day_key = ?",
    dayKey,
  ).one().count;
}

function suppress(storage: SchedulerStorage, id: string, at: string, code: string): void {
  storage.transaction(() => {
    storage.sql.exec(
      `UPDATE push_dispatches SET status = 'suppressed', updated_at = ?, error_code = ?
       WHERE id = ? AND status IN ('queued', 'retry', 'sending')`,
      at,
      code,
      id,
    );
  });
}

function defer(storage: SchedulerStorage, id: string, until: string, at: string, code: string): void {
  storage.transaction(() => {
    storage.sql.exec(
      `UPDATE push_dispatches SET status = 'retry', not_before = ?, updated_at = ?, error_code = ?
       WHERE id = ? AND status IN ('queued', 'retry', 'sending')`,
      until,
      at,
      code,
      id,
    );
  });
}

function eligible(storage: SchedulerStorage, dispatch: PushDispatchRecord, now: string): { item?: AttentionItem; deferUntil?: string; suppressCode?: string } {
  const item = readAttention(storage.sql, dispatch.attentionId);
  if (!item || item.status !== "active" || item.conditionHash !== dispatch.conditionHash || item.severity !== dispatch.severity) {
    return { suppressCode: "attention_stale" };
  }
  const preferences = readAttentionPreferences(storage.sql);
  if (!preferences.pushEnabled || !preferences.pushKinds[item.kind]) return { suppressCode: "push_disabled" };
  if (ATTENTION_SEVERITY_RANK[item.severity] < ATTENTION_SEVERITY_RANK[preferences.pushMinimumSeverity]) {
    return { suppressCode: "severity_below_threshold" };
  }
  if (isQuiet(storage.sql, now)) return { item, deferUntil: quietEnd(storage.sql, now) };
  if (sentToday(storage.sql, now) >= preferences.maxPushPerLocalDay) return { suppressCode: "daily_budget" };
  return { item };
}

function claim(storage: SchedulerStorage, dispatch: PushDispatchRecord, now: string): PushDispatchRecord | null {
  let claimed = false;
  storage.transaction(() => {
    const current = readDispatch(storage.sql, dispatch.id);
    if (!current || !["queued", "retry", "sending"].includes(current.status) || current.notBefore > now) return;
    storage.sql.exec(
      `UPDATE push_dispatches SET status = 'sending', attempt = attempt + 1, not_before = ?,
       updated_at = ?, error_code = NULL WHERE id = ?`,
      new Date(validMs(now) + SEND_LEASE_MS).toISOString(),
      now,
      dispatch.id,
    );
    claimed = true;
  });
  return claimed ? readDispatch(storage.sql, dispatch.id) : null;
}

function successfulDeliveryExists(sql: SqlExecutorLike, dispatchId: string, subscriptionId: string): boolean {
  return sql.exec<CountRow>(
    `SELECT COUNT(*) AS count FROM push_deliveries
     WHERE dispatch_id = ? AND subscription_id = ? AND status = 'sent'`,
    dispatchId,
    subscriptionId,
  ).one().count > 0;
}

function recordDelivery(
  storage: SchedulerStorage,
  dispatch: PushDispatchRecord,
  subscription: PushSubscriptionRecord,
  result: WebPushResult,
  at: string,
): void {
  storage.transaction(() => {
    storage.sql.exec(
      `INSERT OR IGNORE INTO push_deliveries
       (id, dispatch_id, attention_id, subscription_id, condition_hash, status, attempt,
        created_at, updated_at, last_attempt_at, sent_at, response_status, error_code)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      `delivery:${dispatch.id}:${subscription.id}:${dispatch.attempt}`,
      dispatch.id,
      dispatch.attentionId,
      subscription.id,
      dispatch.conditionHash,
      result.ok ? "sent" : result.permanent ? "failed" : "retry",
      dispatch.attempt,
      at,
      at,
      at,
      result.ok ? at : null,
      result.status ?? null,
      result.errorCode ?? null,
    );
    if (result.ok) {
      storage.sql.exec(
        `UPDATE push_subscriptions SET last_success_at = ?, updated_at = ?, failure_count = 0 WHERE id = ?`,
        at,
        at,
        subscription.id,
      );
    } else {
      storage.sql.exec(
        `UPDATE push_subscriptions SET last_failure_at = ?, updated_at = ?, failure_count = failure_count + 1,
         disabled_at = CASE WHEN ? THEN ? ELSE disabled_at END WHERE id = ?`,
        at,
        at,
        result.permanent ? 1 : 0,
        result.permanent ? at : null,
        subscription.id,
      );
    }
  });
}

function finalize(
  storage: SchedulerStorage,
  dispatch: PushDispatchRecord,
  now: string,
  sent: number,
  retryable: number,
): void {
  storage.transaction(() => {
    if (retryable > 0 && dispatch.attempt <= PUSH_RETRY_DELAYS_MS.length) {
      const retryAt = new Date(validMs(now) + PUSH_RETRY_DELAYS_MS[dispatch.attempt - 1]!).toISOString();
      storage.sql.exec(
        `UPDATE push_dispatches SET status = 'retry', not_before = ?, updated_at = ?, error_code = 'retryable_delivery'
         WHERE id = ?`,
        retryAt,
        now,
        dispatch.id,
      );
      return;
    }
    if (sent > 0) {
      const dayKey = localParts(now, readPlanningPreferences(storage.sql).timezone).dayKey;
      storage.sql.exec(
        `UPDATE push_dispatches SET status = 'sent', sent_at = ?, updated_at = ?, local_day_key = ?, error_code = NULL
         WHERE id = ?`,
        now,
        now,
        dayKey,
        dispatch.id,
      );
      return;
    }
    storage.sql.exec(
      `UPDATE push_dispatches SET status = 'failed', updated_at = ?, error_code = ? WHERE id = ?`,
      now,
      retryable > 0 ? "retry_exhausted" : "no_successful_delivery",
      dispatch.id,
    );
  });
}

function configFromEnv(env: PushRuntimeEnv): WebPushConfig | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK || !env.VAPID_SUBJECT) return null;
  try {
    return {
      vapidPublicKey: env.VAPID_PUBLIC_KEY,
      vapidPrivateJwk: JSON.parse(env.VAPID_PRIVATE_JWK) as JsonWebKey,
      vapidSubject: env.VAPID_SUBJECT,
      ttlSeconds: Math.max(60, Math.min(86_400, Number(env.PUSH_TTL_SECONDS ?? "3600") || 3600)),
    };
  } catch {
    return null;
  }
}

export interface PushProcessResult {
  attemptedDispatches: number;
  sentDispatches: number;
  suppressedDispatches: number;
  nextAttemptAt?: string;
  configurationMissing: boolean;
}

export async function deliverDuePushes(
  storage: SchedulerStorage,
  env: PushRuntimeEnv,
  now: string,
  sender: WebPushSender = sendWebPush,
): Promise<PushProcessResult> {
  const due = dueDispatches(storage.sql, now);
  if (!due.length) return { attemptedDispatches: 0, sentDispatches: 0, suppressedDispatches: 0, configurationMissing: false };
  const config = configFromEnv(env);
  let attemptedDispatches = 0;
  let sentDispatches = 0;
  let suppressedDispatches = 0;

  for (const dispatch of due) {
    const decision = eligible(storage, dispatch, now);
    if (decision.suppressCode) {
      suppress(storage, dispatch.id, now, decision.suppressCode);
      suppressedDispatches += 1;
      continue;
    }
    if (decision.deferUntil) {
      defer(storage, dispatch.id, decision.deferUntil, now, "quiet_hours");
      continue;
    }
    if (!config) {
      defer(storage, dispatch.id, new Date(validMs(now) + PUSH_CONFIG_RETRY_MS).toISOString(), now, "push_not_configured");
      continue;
    }

    const subscriptions = listPushSubscriptions(storage.sql).filter((subscription) => !subscription.disabledAt);
    if (!subscriptions.length) {
      suppress(storage, dispatch.id, now, "no_subscriptions");
      suppressedDispatches += 1;
      continue;
    }
    const claimed = claim(storage, dispatch, now);
    if (!claimed || !decision.item) continue;
    attemptedDispatches += 1;
    let sent = 0;
    let retryable = 0;

    for (const subscription of subscriptions) {
      if (successfulDeliveryExists(storage.sql, claimed.id, subscription.id)) {
        sent += 1;
        continue;
      }
      const result = await sender(subscription, decision.item, config, now);
      recordDelivery(storage, claimed, subscription, result, now);
      if (result.ok) sent += 1;
      else if (!result.permanent) retryable += 1;
    }

    finalize(storage, claimed, now, sent, retryable);
    if (readDispatch(storage.sql, claimed.id)?.status === "sent") sentDispatches += 1;
  }

  return {
    attemptedDispatches,
    sentDispatches,
    suppressedDispatches,
    nextAttemptAt: nextPushWakeAt(storage.sql),
    configurationMissing: config === null,
  };
}

export function nextPushWakeAt(sql: SqlExecutorLike): string | undefined {
  return sql.exec<TimeRow>(
    `SELECT MIN(not_before) AS value FROM push_dispatches WHERE status IN ('queued', 'retry', 'sending')`,
  ).one().value ?? undefined;
}

export function requeueNoSubscriptionDispatches(sql: SqlExecutorLike, at: string): void {
  sql.exec(
    `UPDATE push_dispatches SET status = 'queued', not_before = ?, updated_at = ?, error_code = NULL
     WHERE status = 'suppressed' AND error_code = 'no_subscriptions'
       AND attention_id IN (SELECT id FROM attention_items WHERE status = 'active')`,
    at,
    at,
  );
}

export function cancelDispatchesForAttention(sql: SqlExecutorLike, attentionId: string, at: string, code: string): void {
  sql.exec(
    `UPDATE push_dispatches SET status = 'cancelled', updated_at = ?, error_code = ?
     WHERE attention_id = ? AND status IN ('queued', 'retry', 'sending')`,
    at,
    code,
    attentionId,
  );
}

export function queueDispatch(sql: SqlExecutorLike, item: AttentionItem, at: string): void {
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
