import type { SchedulerStorage } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";
import { readAttentionPreferences } from "./orchestration";
import { sendWebPush, type WebPushConfig, type WebPushResult } from "./web-push";
import {
  ATTENTION_SEVERITY_RANK,
  type AttentionItem,
  type AttentionKind,
  type AttentionSeverity,
  type PushSubscriptionRecord,
} from "./types";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface DueDeliveryRow extends Record<string, SqlScalar> {
  id: string;
  attention_id: string;
  subscription_id: string;
  condition_hash: string;
  attempt: number;
  not_before: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  attention_status: AttentionItem["status"];
  title: string;
  body: string;
  source_type: AttentionItem["sourceType"];
  source_id: string;
  source_occurrence_key: string | null;
  action_at: string | null;
  payload: string;
  first_detected_at: string;
  last_detected_at: string;
  activated_at: string;
  acknowledged_at: string | null;
  snoozed_until: string | null;
  resolved_at: string | null;
  updated_at: string;
  item_version: number;
  current_condition_hash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  device_label: string | null;
  subscription_created_at: string;
  subscription_updated_at: string;
  last_success_at: string | null;
  last_failure_at: string | null;
  failure_count: number;
  disabled_at: string | null;
}

interface TimeRow extends Record<string, SqlScalar> { value: string | null }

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
const STUCK_SENDING_MS = 120_000;
const MAX_DELIVERIES_PER_WAKE = 12;

function validMs(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new RangeError("Push timestamp is invalid");
  return parsed;
}

function configFromEnv(env: PushRuntimeEnv): WebPushConfig | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_JWK || !env.VAPID_SUBJECT) return null;
  try {
    const privateJwk = JSON.parse(env.VAPID_PRIVATE_JWK) as JsonWebKey;
    if (privateJwk.kty !== "EC" || privateJwk.crv !== "P-256" || !privateJwk.d || !privateJwk.x || !privateJwk.y) return null;
    return {
      vapidPublicKey: env.VAPID_PUBLIC_KEY,
      vapidPrivateJwk: privateJwk,
      vapidSubject: env.VAPID_SUBJECT,
      ttlSeconds: Math.max(60, Math.min(86_400, Number(env.PUSH_TTL_SECONDS ?? "3600") || 3600)),
    };
  } catch {
    return null;
  }
}

function rowToItem(row: DueDeliveryRow): AttentionItem {
  return {
    id: row.attention_id,
    dedupeKey: "",
    dominanceKey: "",
    dominanceRank: 0,
    kind: row.kind,
    severity: row.severity,
    status: row.attention_status,
    title: row.title,
    body: row.body,
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceOccurrenceKey: row.source_occurrence_key ?? undefined,
    conditionHash: row.current_condition_hash,
    actionAt: row.action_at ?? undefined,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    firstDetectedAt: row.first_detected_at,
    lastDetectedAt: row.last_detected_at,
    activatedAt: row.activated_at,
    acknowledgedAt: row.acknowledged_at ?? undefined,
    snoozedUntil: row.snoozed_until ?? undefined,
    resolvedAt: row.resolved_at ?? undefined,
    updatedAt: row.updated_at,
    version: row.item_version,
  };
}

function rowToSubscription(row: DueDeliveryRow): PushSubscriptionRecord {
  return {
    id: row.subscription_id,
    endpoint: row.endpoint,
    p256dh: row.p256dh,
    auth: row.auth,
    deviceLabel: row.device_label ?? undefined,
    createdAt: row.subscription_created_at,
    updatedAt: row.subscription_updated_at,
    lastSuccessAt: row.last_success_at ?? undefined,
    lastFailureAt: row.last_failure_at ?? undefined,
    failureCount: row.failure_count,
    disabledAt: row.disabled_at ?? undefined,
  };
}

function recoverStuckSending(storage: SchedulerStorage, now: string): void {
  const cutoff = new Date(validMs(now) - STUCK_SENDING_MS).toISOString();
  storage.transaction(() => {
    storage.sql.exec(
      `UPDATE push_deliveries
       SET status = 'retry', not_before = ?, updated_at = ?, error_code = 'push_interrupted'
       WHERE status = 'sending' AND last_attempt_at IS NOT NULL AND last_attempt_at <= ?`,
      now, now, cutoff,
    );
  });
}

function dueRows(sql: SqlExecutorLike, now: string): DueDeliveryRow[] {
  return sql.exec<DueDeliveryRow>(
    `SELECT d.id, d.attention_id, d.subscription_id, d.condition_hash, d.attempt, d.not_before,
            a.kind, a.severity, a.status AS attention_status, a.title, a.body,
            a.source_type, a.source_id, a.source_occurrence_key, a.action_at, a.payload,
            a.first_detected_at, a.last_detected_at, a.activated_at, a.acknowledged_at,
            a.snoozed_until, a.resolved_at, a.updated_at, a.version AS item_version,
            a.condition_hash AS current_condition_hash,
            s.endpoint, s.p256dh, s.auth, s.device_label,
            s.created_at AS subscription_created_at, s.updated_at AS subscription_updated_at,
            s.last_success_at, s.last_failure_at, s.failure_count, s.disabled_at
     FROM push_deliveries d
     JOIN attention_items a ON a.id = d.attention_id
     JOIN push_subscriptions s ON s.id = d.subscription_id
     WHERE d.status IN ('queued', 'retry') AND d.not_before <= ?
     ORDER BY d.not_before ASC, d.id ASC
     LIMIT ${MAX_DELIVERIES_PER_WAKE}`,
    now,
  ).toArray();
}

function suppress(storage: SchedulerStorage, id: string, at: string, code: string): void {
  storage.transaction(() => {
    storage.sql.exec(
      `UPDATE push_deliveries SET status = 'suppressed', updated_at = ?, error_code = ?
       WHERE id = ? AND status IN ('queued', 'retry', 'sending')`,
      at, code, id,
    );
  });
}

function claim(storage: SchedulerStorage, row: DueDeliveryRow, now: string): boolean {
  let claimed = false;
  storage.transaction(() => {
    const current = storage.sql.exec<{ status: string; not_before: string } & Record<string, SqlScalar>>(
      "SELECT status, not_before FROM push_deliveries WHERE id = ? LIMIT 1", row.id,
    ).toArray()[0];
    if (!current || !["queued", "retry"].includes(current.status) || current.not_before > now) return;
    storage.sql.exec(
      `UPDATE push_deliveries SET status = 'sending', attempt = attempt + 1,
       last_attempt_at = ?, updated_at = ?, error_code = NULL WHERE id = ?`,
      now, now, row.id,
    );
    claimed = true;
  });
  return claimed;
}

function markSuccess(storage: SchedulerStorage, row: DueDeliveryRow, now: string, status: number): void {
  storage.transaction(() => {
    storage.sql.exec(
      `UPDATE push_deliveries SET status = 'sent', sent_at = ?, updated_at = ?, response_status = ?, error_code = NULL
       WHERE id = ? AND status = 'sending'`,
      now, now, status, row.id,
    );
    storage.sql.exec(
      `UPDATE push_subscriptions SET last_success_at = ?, updated_at = ?, failure_count = 0 WHERE id = ?`,
      now, now, row.subscription_id,
    );
  });
}

function markFailure(storage: SchedulerStorage, row: DueDeliveryRow, now: string, result: WebPushResult): void {
  storage.transaction(() => {
    const attempt = row.attempt + 1;
    if (!result.permanent && attempt <= PUSH_RETRY_DELAYS_MS.length) {
      const retryAt = new Date(validMs(now) + PUSH_RETRY_DELAYS_MS[attempt - 1]!).toISOString();
      storage.sql.exec(
        `UPDATE push_deliveries SET status = 'retry', not_before = ?, updated_at = ?, response_status = ?, error_code = ?
         WHERE id = ? AND status = 'sending'`,
        retryAt, now, result.status ?? null, result.errorCode ?? "push_failed", row.id,
      );
    } else {
      storage.sql.exec(
        `UPDATE push_deliveries SET status = 'failed', updated_at = ?, response_status = ?, error_code = ?
         WHERE id = ? AND status = 'sending'`,
        now, result.status ?? null, result.errorCode ?? "push_failed", row.id,
      );
    }
    storage.sql.exec(
      `UPDATE push_subscriptions SET last_failure_at = ?, updated_at = ?, failure_count = failure_count + 1,
       disabled_at = CASE WHEN ? THEN ? ELSE disabled_at END WHERE id = ?`,
      now, now, result.permanent ? 1 : 0, result.permanent ? now : null, row.subscription_id,
    );
  });
}

function deferMissingConfig(storage: SchedulerStorage, rows: DueDeliveryRow[], now: string): string {
  const next = new Date(validMs(now) + PUSH_CONFIG_RETRY_MS).toISOString();
  storage.transaction(() => {
    for (const row of rows) {
      storage.sql.exec(
        `UPDATE push_deliveries SET status = 'retry', not_before = ?, updated_at = ?, error_code = 'push_not_configured'
         WHERE id = ? AND status IN ('queued', 'retry')`,
        next, now, row.id,
      );
    }
  });
  return next;
}

export interface PushProcessResult {
  attempted: number;
  sent: number;
  failed: number;
  suppressed: number;
  nextAttemptAt?: string;
  configurationMissing: boolean;
}

export async function deliverDuePushes(
  storage: SchedulerStorage,
  env: PushRuntimeEnv,
  now: string,
  sender: WebPushSender = sendWebPush,
): Promise<PushProcessResult> {
  recoverStuckSending(storage, now);
  const rows = dueRows(storage.sql, now);
  if (!rows.length) return { attempted: 0, sent: 0, failed: 0, suppressed: 0, configurationMissing: false };

  const config = configFromEnv(env);
  if (!config) {
    return {
      attempted: 0, sent: 0, failed: 0, suppressed: 0,
      nextAttemptAt: deferMissingConfig(storage, rows, now), configurationMissing: true,
    };
  }

  const preferences = readAttentionPreferences(storage.sql);
  let attempted = 0;
  let sent = 0;
  let failed = 0;
  let suppressed = 0;

  for (const row of rows) {
    if (
      row.disabled_at || row.attention_status !== "active" || row.condition_hash !== row.current_condition_hash ||
      !preferences.pushEnabled || !preferences.pushKinds[row.kind] ||
      ATTENTION_SEVERITY_RANK[row.severity] < ATTENTION_SEVERITY_RANK[preferences.pushMinimumSeverity]
    ) {
      suppress(storage, row.id, now, "push_no_longer_eligible");
      suppressed += 1;
      continue;
    }
    if (!claim(storage, row, now)) continue;
    attempted += 1;
    const result = await sender(rowToSubscription(row), rowToItem(row), config, now);
    if (result.ok) {
      markSuccess(storage, row, now, result.status ?? 201);
      sent += 1;
    } else {
      markFailure(storage, row, now, result);
      failed += 1;
    }
  }

  return { attempted, sent, failed, suppressed, nextAttemptAt: nextPushWakeAt(storage.sql), configurationMissing: false };
}

export function nextPushWakeAt(sql: SqlExecutorLike): string | undefined {
  return sql.exec<TimeRow>(
    `SELECT MIN(not_before) AS value FROM push_deliveries WHERE status IN ('queued', 'retry', 'sending')`,
  ).one().value ?? undefined;
}
