import type { SqlExecutorLike } from "../schema";
import { PUSH_RETRY_DELAYS_MS, type AttentionSeverity } from "./contracts";

type SqlScalar = string | number | null | ArrayBuffer | ArrayBufferView;

interface DeliveryJoinRow extends Record<string, SqlScalar> {
  id: string;
  attention_id: string;
  subscription_id: string;
  status: "pending" | "retry" | "sent" | "failed";
  attempt: number;
  next_attempt_at: string | null;
  endpoint: string;
  severity: AttentionSeverity;
}

function base64UrlBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function base64Url(value: Uint8Array | string): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function configuredSubject(env: CloudflareEnv): string | null {
  const value = env.WEB_PUSH_VAPID_SUBJECT ?? env.BETTER_AUTH_URL;
  if (!value) return null;
  if (value.startsWith("mailto:")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

async function createVapidAuthorization(env: CloudflareEnv, endpoint: string, at: string): Promise<string> {
  const publicKey = env.WEB_PUSH_VAPID_PUBLIC_KEY;
  const privateKey = env.WEB_PUSH_VAPID_PRIVATE_KEY;
  const subject = configuredSubject(env);
  if (!publicKey || !privateKey || !subject) throw new Error("push_not_configured");

  const publicBytes = base64UrlBytes(publicKey);
  const privateBytes = base64UrlBytes(privateKey);
  if (publicBytes.length !== 65 || publicBytes[0] !== 4 || privateBytes.length !== 32) {
    throw new Error("push_invalid_vapid_key");
  }
  const x = base64Url(publicBytes.slice(1, 33));
  const y = base64Url(publicBytes.slice(33, 65));
  const d = base64Url(privateBytes);
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x, y, d, ext: true },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const audience = new URL(endpoint).origin;
  const issued = Math.floor(Date.parse(at) / 1000);
  const header = base64Url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = base64Url(JSON.stringify({ aud: audience, exp: issued + 12 * 60 * 60, sub: subject }));
  const signingInput = `${header}.${claims}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      new TextEncoder().encode(signingInput),
    ),
  );
  return `vapid t=${signingInput}.${base64Url(signature)}, k=${publicKey}`;
}

function retryLimit(env: CloudflareEnv): number {
  const value = Number(env.ATTENTION_PUSH_RETRY_LIMIT ?? "4");
  return Number.isInteger(value) ? Math.max(1, Math.min(PUSH_RETRY_DELAYS_MS.length + 1, value)) : 4;
}

function nextDelay(attemptNumber: number): number {
  return PUSH_RETRY_DELAYS_MS[Math.min(attemptNumber - 1, PUSH_RETRY_DELAYS_MS.length - 1)]!;
}

function dueRows(sql: SqlExecutorLike, at: string): DeliveryJoinRow[] {
  return sql
    .exec<DeliveryJoinRow>(
      `SELECT d.id, d.attention_id, d.subscription_id, d.status, d.attempt, d.next_attempt_at,
              s.endpoint, a.severity
       FROM attention_push_deliveries d
       JOIN attention_subscriptions s ON s.id = d.subscription_id
       JOIN attention_items a ON a.id = d.attention_id
       WHERE d.status IN ('pending', 'retry')
         AND d.next_attempt_at IS NOT NULL
         AND d.next_attempt_at <= ?
         AND s.disabled_at IS NULL
         AND a.status = 'active'
       ORDER BY d.next_attempt_at ASC, d.id ASC
       LIMIT 25`,
      at,
    )
    .toArray();
}

function markRetry(sql: SqlExecutorLike, row: DeliveryJoinRow, attempt: number, at: string, code: string, status?: number): void {
  const limit = attempt >= 1 ? attempt : 1;
  const next = new Date(Date.parse(at) + nextDelay(limit)).toISOString();
  sql.exec(
    `UPDATE attention_push_deliveries
     SET status = 'retry', attempt = ?, next_attempt_at = ?, response_status = ?, error_code = ?, updated_at = ?
     WHERE id = ?`,
    attempt,
    next,
    status ?? null,
    code,
    at,
    row.id,
  );
}

function markFailed(sql: SqlExecutorLike, row: DeliveryJoinRow, attempt: number, at: string, code: string, status?: number): void {
  sql.exec(
    `UPDATE attention_push_deliveries
     SET status = 'failed', attempt = ?, next_attempt_at = NULL, response_status = ?, error_code = ?, updated_at = ?
     WHERE id = ?`,
    attempt,
    status ?? null,
    code,
    at,
    row.id,
  );
}

function disableSubscription(sql: SqlExecutorLike, subscriptionId: string, at: string): void {
  sql.exec(
    `UPDATE attention_subscriptions
     SET disabled_at = ?, updated_at = ?, failure_count = failure_count + 1
     WHERE id = ?`,
    at,
    at,
    subscriptionId,
  );
}

export interface PushProcessResult {
  configured: boolean;
  attempted: number;
  sent: number;
  retried: number;
  failed: number;
}

export async function processDuePushDeliveries(
  sql: SqlExecutorLike,
  env: CloudflareEnv,
  at: string,
  fetchImpl: typeof fetch = fetch,
): Promise<PushProcessResult> {
  const rows = dueRows(sql, at);
  if (rows.length === 0) return { configured: true, attempted: 0, sent: 0, retried: 0, failed: 0 };
  if (!env.WEB_PUSH_VAPID_PUBLIC_KEY || !env.WEB_PUSH_VAPID_PRIVATE_KEY || !configuredSubject(env)) {
    const next = new Date(Date.parse(at) + 60 * 60 * 1000).toISOString();
    for (const row of rows) {
      sql.exec(
        `UPDATE attention_push_deliveries
         SET status = 'retry', next_attempt_at = ?, error_code = 'push_not_configured', updated_at = ?
         WHERE id = ?`,
        next,
        at,
        row.id,
      );
    }
    return { configured: false, attempted: 0, sent: 0, retried: rows.length, failed: 0 };
  }

  let sent = 0;
  let retried = 0;
  let failed = 0;
  const maxAttempts = retryLimit(env);

  for (const row of rows) {
    const attempt = row.attempt + 1;
    try {
      const authorization = await createVapidAuthorization(env, row.endpoint, at);
      const response = await fetchImpl(row.endpoint, {
        method: "POST",
        headers: {
          Authorization: authorization,
          TTL: "86400",
          Urgency: row.severity === "critical" || row.severity === "urgent" ? "high" : "normal",
        },
      });
      if (response.ok) {
        sql.exec(
          `UPDATE attention_push_deliveries
           SET status = 'sent', attempt = ?, next_attempt_at = NULL, response_status = ?, error_code = NULL,
               updated_at = ?, sent_at = ?
           WHERE id = ?`,
          attempt,
          response.status,
          at,
          at,
          row.id,
        );
        sql.exec(
          `UPDATE attention_subscriptions
           SET failure_count = 0, last_success_at = ?, updated_at = ? WHERE id = ?`,
          at,
          at,
          row.subscription_id,
        );
        sent += 1;
        continue;
      }
      if (response.status === 404 || response.status === 410) {
        disableSubscription(sql, row.subscription_id, at);
        markFailed(sql, row, attempt, at, "subscription_gone", response.status);
        failed += 1;
        continue;
      }
      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < maxAttempts) {
        markRetry(sql, row, attempt, at, `push_http_${response.status}`, response.status);
        retried += 1;
      } else {
        markFailed(sql, row, attempt, at, `push_http_${response.status}`, response.status);
        failed += 1;
      }
    } catch (error) {
      const code = error instanceof Error && error.message.startsWith("push_") ? error.message : "push_network_error";
      if (attempt < maxAttempts) {
        markRetry(sql, row, attempt, at, code);
        retried += 1;
      } else {
        markFailed(sql, row, attempt, at, code);
        failed += 1;
      }
    }
  }

  return { configured: true, attempted: rows.length, sent, retried, failed };
}
