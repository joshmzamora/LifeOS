import type { Task } from "@lifeos/core";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import type { SchedulerStorage } from "../plan-orchestration";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "../schema";
import {
  enqueueAttentionEvaluation,
  listPushSubscriptions,
  processPendingAttention,
  updateAttentionPreferences,
  upsertPushSubscription,
} from "./orchestration";
import { deliverDuePushes, type PushRuntimeEnv, type WebPushSender } from "./push";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

function cursor<T>(rows: T[]): SqlCursorLike<T> {
  return { toArray: () => rows, one: () => {
    if (rows.length !== 1) throw new Error(`Expected one row, received ${rows.length}`);
    return rows[0]!;
  } };
}

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}
  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (bindings.length === 0) {
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(this.database.prepare(query).all() as T[]);
      this.database.exec(query);
      return cursor<T>([]);
    }
    const statement = this.database.prepare(query);
    const params = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(statement.all(...params) as T[]);
    statement.run(...params);
    return cursor<T>([]);
  }
}

class Storage implements SchedulerStorage {
  readonly database = new DatabaseSync(":memory:");
  readonly sql = new NodeSqlExecutor(this.database);
  constructor() {
    ensureLifeOSSchema(this.sql);
    this.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at) VALUES ('planning_preferences', ?, ?)`,
      JSON.stringify({ timezone: "UTC", dayStartsAt: "07:00", dayEndsAt: "22:00", defaultMinimumBreakMinutes: 0 }),
      BASE,
    );
  }
  transaction<T>(callback: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try { const result = callback(); this.database.exec("COMMIT"); return result; }
    catch (error) { this.database.exec("ROLLBACK"); throw error; }
  }
}

const BASE = "2026-08-09T21:00:00.000Z";
const ENV: PushRuntimeEnv = {
  VAPID_PUBLIC_KEY: "fake-public",
  VAPID_PRIVATE_JWK: JSON.stringify({ kty: "EC", crv: "P-256", x: "x", y: "y", d: "d" }),
  VAPID_SUBJECT: "mailto:ops@example.com",
  PUSH_TTL_SECONDS: "3600",
};

function saveOverdue(storage: Storage, id = "task-1"): void {
  const value: Task = {
    id,
    title: id,
    due: "2026-08-09T20:00:00.000Z",
    estimatedMinutes: 30,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: BASE,
  };
  storage.sql.exec("INSERT INTO entities (entity_type, id, payload, updated_at) VALUES ('task', ?, ?, ?)", id, JSON.stringify(value), BASE);
}

function subscription(storage: Storage, endpoint: string): void {
  upsertPushSubscription(storage.sql, {
    endpoint,
    keys: { p256dh: "abcdefghijklmnopqrstuvwxyz0123456789", auth: "abcdefghijk" },
    deviceLabel: endpoint,
  }, BASE);
}

function prepare(storage: Storage, preferences: Record<string, unknown> = {}): void {
  updateAttentionPreferences(storage.sql, {
    pushEnabled: true,
    quietHours: { enabled: true, start: "22:00", end: "07:00" },
    ...preferences,
  }, BASE);
  saveOverdue(storage);
  storage.transaction(() => enqueueAttentionEvaluation(storage.sql, "task_changed", BASE, true));
  processPendingAttention(storage, BASE);
}

function dispatch(storage: Storage): Record<string, unknown> {
  return storage.database.prepare("SELECT * FROM push_dispatches ORDER BY created_at LIMIT 1").get() as Record<string, unknown>;
}

describe("attention push delivery", () => {
  it("defers delivery during quiet hours without invoking the external sender", async () => {
    const storage = new Storage();
    subscription(storage, "https://push.example/device-a");
    prepare(storage);
    const sender = vi.fn<WebPushSender>();
    await deliverDuePushes(storage, ENV, "2026-08-09T23:00:00.000Z", sender);
    expect(sender).not.toHaveBeenCalled();
    expect(dispatch(storage).status).toBe("retry");
    expect(Date.parse(String(dispatch(storage).not_before))).toBeGreaterThan(Date.parse("2026-08-09T23:00:00.000Z"));
  });

  it("enforces the per-user daily push budget before network delivery", async () => {
    const storage = new Storage();
    subscription(storage, "https://push.example/device-a");
    prepare(storage, { quietHours: { enabled: false, start: "22:00", end: "07:00" }, maxPushPerLocalDay: 0 });
    const sender = vi.fn<WebPushSender>();
    await deliverDuePushes(storage, ENV, BASE, sender);
    expect(sender).not.toHaveBeenCalled();
    expect(dispatch(storage).status).toBe("suppressed");
    expect(dispatch(storage).error_code).toBe("daily_budget");
  });

  it("delivers one dispatch across devices while recording per-device results", async () => {
    const storage = new Storage();
    subscription(storage, "https://push.example/device-a");
    subscription(storage, "https://push.example/device-b");
    prepare(storage, { quietHours: { enabled: false, start: "22:00", end: "07:00" } });
    const sender = vi.fn<WebPushSender>().mockResolvedValue({ ok: true, status: 201 });
    const result = await deliverDuePushes(storage, ENV, BASE, sender);
    expect(sender).toHaveBeenCalledTimes(2);
    expect(result.sentDispatches).toBe(1);
    expect(dispatch(storage).status).toBe("sent");
    expect(storage.database.prepare("SELECT COUNT(*) AS count FROM push_deliveries WHERE status = 'sent'").get()).toEqual({ count: 2 });
  });

  it("uses deterministic retries and cancels a resolved alert before retrying", async () => {
    const storage = new Storage();
    subscription(storage, "https://push.example/device-a");
    prepare(storage, { quietHours: { enabled: false, start: "22:00", end: "07:00" } });
    const sender = vi.fn<WebPushSender>().mockResolvedValue({ ok: false, status: 503, errorCode: "transient", permanent: false });
    await deliverDuePushes(storage, ENV, BASE, sender);
    expect(dispatch(storage).status).toBe("retry");
    expect(dispatch(storage).not_before).toBe("2026-08-09T21:00:30.000Z");

    storage.database.exec("UPDATE attention_items SET status = 'resolved', resolved_at = '2026-08-09T21:00:20.000Z'");
    await deliverDuePushes(storage, ENV, "2026-08-09T21:00:30.000Z", sender);
    expect(sender).toHaveBeenCalledTimes(1);
    expect(dispatch(storage).status).toBe("suppressed");
    expect(dispatch(storage).error_code).toBe("attention_no_longer_eligible");
  });

  it("disables permanently invalid subscriptions after a permanent push failure", async () => {
    const storage = new Storage();
    subscription(storage, "https://push.example/device-a");
    prepare(storage, { quietHours: { enabled: false, start: "22:00", end: "07:00" } });
    const sender = vi.fn<WebPushSender>().mockResolvedValue({ ok: false, status: 410, errorCode: "gone", permanent: true });
    await deliverDuePushes(storage, ENV, BASE, sender);
    expect(listPushSubscriptions(storage.sql)[0]?.disabledAt).toBe(BASE);
    expect(dispatch(storage).status).toBe("failed");
  });

  it("defers rather than failing when VAPID secrets are not configured", async () => {
    const storage = new Storage();
    subscription(storage, "https://push.example/device-a");
    prepare(storage, { quietHours: { enabled: false, start: "22:00", end: "07:00" } });
    const sender = vi.fn<WebPushSender>();
    const result = await deliverDuePushes(storage, {}, BASE, sender);
    expect(result.configurationMissing).toBe(true);
    expect(sender).not.toHaveBeenCalled();
    expect(dispatch(storage).status).toBe("retry");
  });
});
