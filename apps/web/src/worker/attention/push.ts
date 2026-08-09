import { sendNotification } from "web-push-neo";
import type { SchedulerStorage } from "../plan-orchestration";
import type { SqlExecutorLike } from "../schema";
import { readAttentionPreferences } from "./orchestration";
import { ATTENTION_SEVERITY_RANK, type AttentionKind, type AttentionSeverity } from "./types";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface DueDeliveryRow extends Record<string, SqlScalar> {
  id: string;
  notification_key: string;
  attention_id: string;
  subscription_id: string;
  condition_hash: string;
  status: string;
  attempt: number;
  not_before: string;
  kind: AttentionKind;
  severity: AttentionSeverity;
  attention_status: string;
  title: string;
  body: string;
  current_condition_hash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  disabled_at: string | null;
}

interface TimeRow extends Record<string, SqlScalar> {
  value: string | null;
}

export interface PushRuntimeEnv {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

export interface WebPushRequest {
  endpoint: string;
  p256dh: string;
  auth: string;
  payload: string;
  vapidPublicKey: string;
  vapidPrivateKey: string;
  vapidSubject: string;
  urgency: "normal" | "high";
  topic: string;
}

export interface WebPushResult {
  statusCode: number;
}

export type WebPushSender = (request: WebPushRequest) => Promise<WebPushResult>;

export const PUSH_RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 3_600_000] as const;
const PUSH_TIMEOUT_MS = 10_000;
const PUSH_CONFIG_RETRY_MS = 3_600_000;
const MAX_DELIVERIES_PER_WAKE = 12;

function validMs(value: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new RangeError("Push timestamp is invalid");
  return parsed;
}

function responseStatus(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const status = (error as { statusCode?: unknown }).statusCode;
  return typeof status === "number" ? status : undefined;
}

function errorCode(error: unknown, status?: number): string {
  if (status) return `push_http_${status}`;
  if (error instanceof DOMException && error.name === "TimeoutError") return "push_timeout";
  if (error instanceof Error && error.name === "AbortError") return "push_timeout";
  return "push_network_error";
}

export const workerWebPushSender: WebPushSender = async (request) => {
  const result = await sendNotification(
    {
      endpoint: request.endpoint,
      keys: { p256dh: request.p256dh, auth: request.auth },
    },
    request.payload,
    {
      vapidDetails: {
        subject: request.vapidSubject,
        publicKey: request.vapidPublicKey,
        privateKey: request.vapidPrivateKey,
      },
      TTL: 60 * 60,
      urgency: request.urgency,
      topic: request.topic,
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
    },
  );
  return { statusCode: result.statusCode };
};

function dueRows(sql: SqlExecutorLike, now: string): DueDeliveryRow[] {
  return sql.exec<DueDeliveryRow>(
    `SELECT d.id, d.notification_key, d.attention_id, d.subscription_id, d.condition_hash,
            d.status, d.attempt, d.not_before,
            a.kind, a.severity, a.status AS attention_status, a.title, a.body,
            a.condition_hash AS current_condition_hash,
            s.endpoint, s.p256dh, s.auth, s.disabled_at
     FROM push_deliveries d
     JOIN attention_items a ON a.id = d.attention_id
     JOIN push_subscriptions s ON s.id = d.subscription_id
     WHERE d.status IN ('queued', 'retry') AND d.not_before <= ?
     ORDER BY d.not_before ASC, d.id ASC
     LIMIT ${MAX_DELIVERIES_PER_WAKE}`,
    now,
  ).toArray();
}

function suppress(storage: SchedulerStorage, deliveryId: string, at: string, code: string): void {
  storage.transaction(() => {
    storage.sql.exec(
      `UPDATE push_deliveries
       SET status = 'suppressed', updated_at = ?, error_code = ?
       WHERE id = ? AND status IN ('queued', 'retry', 'sending')`,
      at, code, deliveryId,
    );
  });
}

function deferMissingConfig(storage: SchedulerStorage, rows: DueDeliveryRow[], now: string): string {
  const next = new Date(validMs(now) + PUSH_CONFIG_RETRY_MS).toISOString();
  storage.transaction(() => {
    for (const row of rows) {
      storage.sql.exec(
        `UPDATE push_deliveries
         SET status = 'retry', not_before = ?, updated_at = ?, error_code = 'push_not_configured'
         WHERE id = ? AND status IN ('queued', 'retry')`,
        next, now, row.id,
      );
    }
  });
  return next;
}

function claim(storage: SchedulerStorage, row: DueDeliveryRow, now: string): boolean {
  let claimed = false;
  storage.transaction(() => {
    const current = storage.sql.exec<DueDeliveryRow>(
      `SELECT d.id, d.notification_key, d.attention_id, d.subscription_id, d.condition_hash,
              d.status, d.attempt, d.not_before,
              a.kind, a.severity, a.status AS attention_status, a.title, a.body,
              a.condition_hash AS current_condition_hash,
              s.endpoint, s.p256dh, s.auth, s.disabled_at
       FROM push_deliveries d
       JOIN attention_items a ON a.id = d.attention_id
       JOIN push_subscriptions s ON s.id = d.subscription_id
       WHERE d.id = ? LIMIT 1`,
      row.id,
    ).toArray()[0];
    if (!current || !["queued", "retry"].includes(current.status) || current.not_before > now) return;
    storage.sql.exec(
      `UPDATE push_deliveries
       SET status = 'sending', attempt = attempt + 1, last_attempt_at = ?, updated_at = ?, error_code = NULL
       WHERE id = ?`,
      now, now, row.id,
    );
    claimed = true;
  });
  return claimed;
}

function markSuccess(storage: SchedulerStorage, row: DueDeliveryRow, now: string, status: number): void {
  storage.transaction(() => {
    storage.sql.exec(
      `UPDATE push_deliveries
       SET status = 'sent', sent_at = ?, updated_at = ?, response_status = ?, error_code = NULL
       WHERE id = ? AND status = 'sending'`,
      now, now, status, row.id,
    );
    storage.sql.exec(
      `UPDATE push_subscriptions
       SET last_success_at = ?, updated_at = ?, failure_count = 0
       WHERE id = ?`,
      now, now, row.subscription_id,
    );
  });
}

function markFailure(
  storage: SchedulerStorage,
  row: DueDeliveryRow,
  now: string,
  status: number | undefined,
  code: string,
): void {
  storage.transaction(() => {
    const currentAttempt = row.attempt + 1;
    const gone = status === 404 || status === 410;
    const retryable = status === undefined || status === 408 || status === 429 || status >= 500;
    if (gone) {
      storage.sql.exec(
        `UPDATE push_subscriptions
         SET disabled_at = ?, last_failure_at = ?, updated_at = ?, failure_count = failure_count + 1
         WHERE id = ?`,
        now, now, now, row.subscription_id,
      );
      storage.sql.exec(
        `UPDATE push_deliveries
         SET status = 'failed', updated_at = ?, response_status = ?, error_code = ?
         WHERE id = ? AND status = 'sending'`,
        now, status ?? null, code, row.id,
      );
      return;
    }

    if (retryable && currentAttempt <= PUSH_RETRY_DELAYS_MS.length) {
      const delay = PUSH_RETRY_DELAYS_MS[currentAttempt - 1]!;
      const retryAt = new Date(validMs(now) + delay).toISOString();
      storage.sql.exec(
        `UPDATE push_deliveries
         SET status = 'retry', not_before = ?, updated_at = ?, response_status = ?, error_code = ?
         WHERE id = ? AND status = 'sending'`,
        retryAt, now, status ?? null, code, row.id,
      );
    } else {
      storage.sql.exec(
        `UPDATE push_deliveries
         SET status = 'failed', updated_at = ?, response_status = ?, error_code = ?
         WHERE id = ? AND status = 'sending'`,
        now, status ?? null, code, row.id,
      );
    }
    storage.sql.exec(
      `UPDATE push_subscriptions
       SET last_failure_at = ?, updated_at = ?, failure_count = failure_count + 1
       WHERE id = ?`,
      now, now, row.subscription_id,
    );
  });
}

export interface PushDeliveryProcessResult {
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
  sender: WebPushSender = workerWebPushSender,
): Promise<PushDeliveryProcessResult> {
  const rows = dueRows(storage.sql, now);
  if (rows.length === 0) return { attempted: 0, sent: 0, failed: 0, suppressed: 0, configurationMissing: false };

  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    return {
      attempted: 0,
      sent: 0,
      failed: 0,
      suppressed: 0,
      nextAttemptAt: deferMissingConfig(storage, rows, now),
      configurationMissing: true,
    };
  }

  const preferences = readAttentionPreferences(storage.sql);
  let attempted = 0;
  let sent = 0;
  let failed = 0;
  let suppressed = 0;

  for (const row of rows) {
    if (
      row.disabled_at ||
      row.attention_status !== "active" ||
      row.condition_hash !== row.current_condition_hash ||
      !preferences.pushEnabled ||
      !preferences.pushKinds[row.kind] ||
      ATTENTION_SEVERITY_RANK[row.severity] < ATTENTION_SEVERITY_RANK[preferences.pushMinimumSeverity]
    ) {
      suppress(storage, row.id, now, "push_no_longer_eligible");
      suppressed += 1;
      continue;
    }
    if (!claim(storage, row, now)) continue;
    attempted += 1;
    try {
      const result = await sender({
        endpoint: row.endpoint,
        p256dh: row.p256dh,
        auth: row.auth,
        payload: JSON.stringify({
          type: "lifeos_attention",
          attentionId: row.attention_id,
          kind: row.kind,
          severity: row.severity,
          title: row.title,
          body: row.body,
          url: "/",
        }),
        vapidPublicKey: env.VAPID_PUBLIC_KEY,
        vapidPrivateKey: env.VAPID_PRIVATE_KEY,
        vapidSubject: env.VAPID_SUBJECT,
        urgency: row.severity === "urgent" ? "high" : "normal",
        topic: row.attention_id.replace(/-/g, "").slice(0, 32),
      });
      if (result.statusCode >= 200 && result.statusCode < 300) {
        markSuccess(storage, row, now, result.statusCode);
        sent += 1;
      } else {
        markFailure(storage, row, now, result.statusCode, `push_http_${result.statusCode}`);
        failed += 1;
      }
    } catch (error) {
      const status = responseStatus(error);
      markFailure(storage, row, now, status, errorCode(error, status));
      failed += 1;
    }
  }

  const nextAttemptAt = storage.sql.exec<TimeRow>(
    `SELECT MIN(not_before) AS value FROM push_deliveries WHERE status IN ('queued', 'retry')`,
  ).one().value ?? undefined;
  return { attempted, sent, failed, suppressed, nextAttemptAt, configurationMissing: false };
}
