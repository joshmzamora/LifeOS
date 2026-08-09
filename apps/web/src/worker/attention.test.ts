import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  enqueueAttentionEvaluation,
  evaluateAttention,
  mutateAttentionItem,
  pushPolicyDecision,
  readAttentionControl,
  readAttentionItems,
  readAttentionPreferences,
  updateAttentionPreferences,
  upsertPushSubscription,
} from "./attention";
import { nextUnifiedAlarmAt, processPushQueue, type PushSender } from "./alarm-coordinator";
import { enqueuePlanningChange, writePlanningControl } from "./automatic-replanning";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";
import type { SchedulerStorage } from "./plan-orchestration";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}
  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (bindings.length === 0) {
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
        return cursor(this.database.prepare(query).all() as T[]);
      }
      this.database.exec(query);
      return cursor<T>([]);
    }
    const statement = this.database.prepare(query);
    const values = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(statement.all(...values) as T[]);
    statement.run(...values);
    return cursor<T>([]);
  }
}

function cursor<T>(values: T[]): SqlCursorLike<T> {
  return {
    toArray: () => values,
    one: () => {
      if (values.length !== 1) throw new Error(`Expected one row, received ${values.length}`);
      return values[0]!;
    },
  };
}

function harness() {
  const database = new DatabaseSync(":memory:");
  const sql = new NodeSqlExecutor(database);
  ensureLifeOSSchema(sql);
  const storage: SchedulerStorage = {
    sql,
    transaction<T>(callback: () => T): T {
      database.exec("BEGIN IMMEDIATE");
      try {
        const value = callback();
        database.exec("COMMIT");
        return value;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at)
     VALUES ('planning_preferences', ?, ?)`,
    JSON.stringify({ timezone: "UTC", dayStartsAt: "07:00", dayEndsAt: "23:00", defaultMinimumBreakMinutes: 10 }),
    "2026-08-09T12:00:00.000Z",
  );
  return { database, sql, storage };
}

function saveEntity(sql: SqlExecutorLike, type: string, value: Record<string, unknown>, at = "2026-08-09T12:00:00.000Z") {
  sql.exec(
    "INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)",
    type,
    String(value.id),
    JSON.stringify(value),
    at,
  );
}

function task(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: id,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-09T10:00:00.000Z",
    updatedAt: "2026-08-09T10:00:00.000Z",
    ...overrides,
  };
}

function event(id: string, start: string, end: string) {
  return {
    id,
    title: id,
    start,
    end,
    category: "school",
    schedulingType: "fixed",
    createdAt: "2026-08-09T10:00:00.000Z",
    updatedAt: "2026-08-09T10:00:00.000Z",
  };
}

function activePlan(sql: SqlExecutorLike) {
  sql.exec(
    `INSERT INTO plans (id, window_start, window_end, generated_at, scheduler_version, input_fingerprint, status)
     VALUES ('plan-1', '2026-08-09T00:00:00.000Z', '2026-08-16T00:00:00.000Z',
             '2026-08-09T11:00:00.000Z', 'v1', 'fp', 'active')`,
  );
}

function block(sql: SqlExecutorLike, id: string, entityId: string, start: string, end: string) {
  sql.exec(
    `INSERT INTO planned_blocks (id, plan_id, entity_type, entity_id, start_at, end_at, reason, state)
     VALUES (?, 'plan-1', 'task', ?, ?, ?, 'test', 'planned')`,
    id,
    entityId,
    start,
    end,
  );
}

function relationship(sql: SqlExecutorLike, id: string, fromType: string, fromId: string, toType: string, toId: string, role: string) {
  sql.exec(
    `INSERT INTO relationships (id, relationship_type, from_type, from_id, to_type, to_id, role, created_at)
     VALUES (?, 'related_to', ?, ?, ?, ?, ?, '2026-08-09T10:00:00.000Z')`,
    id,
    fromType,
    fromId,
    toType,
    toId,
    role,
  );
}

describe("deterministic attention evaluation", () => {
  it("produces every approved attention kind deterministically", () => {
    const { database, sql, storage } = harness();
    const now = "2026-08-09T12:00:00.000Z";
    saveEntity(sql, "task", task("deadline", { due: "2026-08-09T17:00:00.000Z" }));
    saveEntity(sql, "task", task("overdue", { due: "2026-08-09T10:00:00.000Z" }));
    saveEntity(sql, "task", task("high-unscheduled", { priority: "high", due: "2026-08-10T10:00:00.000Z" }));
    saveEntity(sql, "task", task("prep", { priority: "high" }));
    saveEntity(sql, "task", task("follow", { priority: "high" }));
    saveEntity(sql, "task", task("missed"));
    saveEntity(sql, "task", task("risk"));
    saveEntity(sql, "event", event("exam", "2026-08-09T16:00:00.000Z", "2026-08-09T17:00:00.000Z"));
    saveEntity(sql, "event", event("conflict", "2026-08-09T16:30:00.000Z", "2026-08-09T17:30:00.000Z"));
    relationship(sql, "rel-prep", "task", "prep", "event", "exam", "preparation");
    relationship(sql, "rel-follow", "task", "follow", "project", "project-1", "follow_up");
    activePlan(sql);
    block(sql, "block-missed", "missed", "2026-08-09T10:00:00.000Z", "2026-08-09T11:00:00.000Z");
    block(sql, "block-risk", "risk", "2026-08-09T12:05:00.000Z", "2026-08-09T12:35:00.000Z");
    writePlanningControl(sql, {
      version: 1,
      planningStateVersion: 1,
      publishedRevision: 1,
      status: "idle",
      lastPublishedUnscheduled: [],
      lastChange: {
        planId: "plan-1",
        planningStateVersion: 1,
        publishedRevision: 1,
        evaluatedAt: now,
        triggerCodes: ["task_changed"],
        affectedEntities: [],
        changes: [{ identity: "task:risk", kind: "added", entityType: "task", entityId: "risk", nextStart: "2026-08-09T12:05:00.000Z", nextEnd: "2026-08-09T12:35:00.000Z", reasonCodes: ["task_changed"] }],
        unscheduled: [],
      },
    }, now);

    const result = evaluateAttention(storage, now);
    expect(new Set(result.items.map((item) => item.kind))).toEqual(new Set([
      "upcoming_deadline",
      "overdue_work",
      "preparation_needed",
      "schedule_conflict",
      "unscheduled_high_priority",
      "plan_changed",
      "missed_block",
      "at_risk_block",
      "important_follow_up",
    ]));
    const firstOrder = result.items.map((item) => item.dedupeKey);
    const secondOrder = evaluateAttention(storage, now).items.map((item) => item.dedupeKey);
    expect(secondOrder).toEqual(firstOrder);
    database.close();
  });

  it("honors snooze, severity escalation, acknowledgement, dominance, and resolution", () => {
    const { database, sql, storage } = harness();
    saveEntity(sql, "task", task("t1", { due: "2026-08-09T22:00:00.000Z" }));
    let item = evaluateAttention(storage, "2026-08-09T12:00:00.000Z").items.find((value) => value.kind === "upcoming_deadline")!;
    expect(item.severity).toBe("info");
    item = storage.transaction(() => mutateAttentionItem(sql, item.id, "snooze", "2026-08-09T12:01:00.000Z", 360));
    expect(item.status).toBe("snoozed");

    item = evaluateAttention(storage, "2026-08-09T17:30:00.000Z").items.find((value) => value.dedupeKey.includes("t1"))!;
    expect(item.severity).toBe("warning");
    expect(item.status).toBe("active");
    item = storage.transaction(() => mutateAttentionItem(sql, item.id, "acknowledge", "2026-08-09T17:31:00.000Z"));
    expect(item.status).toBe("acknowledged");

    const row = database.prepare("SELECT payload FROM entities WHERE entity_type='task' AND id='t1'").get() as { payload: string };
    const completed = { ...JSON.parse(row.payload), completed: true, updatedAt: "2026-08-09T17:32:00.000Z" };
    database.prepare("UPDATE entities SET payload=?, updated_at=? WHERE entity_type='task' AND id='t1'")
      .run(JSON.stringify(completed), completed.updatedAt);
    evaluateAttention(storage, "2026-08-09T17:33:00.000Z");
    expect(readAttentionItems(sql, true).find((value) => value.id === item.id)?.status).toBe("resolved");

    saveEntity(sql, "task", task("t2", { due: "2026-08-09T18:00:00.000Z" }));
    evaluateAttention(storage, "2026-08-09T17:00:00.000Z");
    const afterDue = evaluateAttention(storage, "2026-08-09T18:01:00.000Z").items.filter((value) => value.subjectId === "t2");
    expect(afterDue.some((value) => value.kind === "overdue_work")).toBe(true);
    expect(afterDue.some((value) => value.kind === "upcoming_deadline")).toBe(false);
    database.close();
  });

  it("suppresses duplicate plan-change attention for one published revision", () => {
    const { database, sql, storage } = harness();
    const now = "2026-08-09T12:00:00.000Z";
    writePlanningControl(sql, {
      version: 1,
      planningStateVersion: 2,
      publishedRevision: 2,
      status: "idle",
      lastPublishedUnscheduled: [],
      lastChange: {
        planId: "plan-2",
        previousPlanId: "plan-1",
        planningStateVersion: 2,
        publishedRevision: 2,
        evaluatedAt: now,
        triggerCodes: ["event_changed"],
        affectedEntities: [],
        changes: [],
        unscheduled: [],
      },
    }, now);
    const first = evaluateAttention(storage, now).items.filter((item) => item.kind === "plan_changed");
    const second = evaluateAttention(storage, "2026-08-09T12:01:00.000Z").items.filter((item) => item.kind === "plan_changed");
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(second[0]!.id).toBe(first[0]!.id);
    expect(database.prepare("SELECT COUNT(*) AS count FROM attention_items WHERE kind='plan_changed'").get()).toEqual({ count: 1 });
    database.close();
  });

  it("resolves block attention from execution state", () => {
    const { database, sql, storage } = harness();
    saveEntity(sql, "task", task("risk"));
    activePlan(sql);
    block(sql, "block-risk", "risk", "2026-08-09T12:05:00.000Z", "2026-08-09T12:35:00.000Z");
    const item = evaluateAttention(storage, "2026-08-09T12:00:00.000Z").items.find((value) => value.kind === "at_risk_block")!;
    sql.exec(
      `INSERT INTO execution_history
       (id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at, status, actual_minutes, metrics, recorded_at, source)
       VALUES ('execution-1','task','risk','block-risk','task:risk','2026-08-09T12:01:00.000Z',NULL,'started',NULL,NULL,'2026-08-09T12:01:00.000Z','user')`,
    );
    evaluateAttention(storage, "2026-08-09T12:02:00.000Z");
    expect(readAttentionItems(sql, true).find((value) => value.id === item.id)?.status).toBe("resolved");
    database.close();
  });
});

describe("attention push policy and alarm coordination", () => {
  it("enforces quiet hours and the daily logical notification budget", async () => {
    const { database, sql, storage } = harness();
    updateAttentionPreferences(sql, { pushEnabled: true, dailyPushBudget: 1, quietHours: { start: "22:00", end: "07:00", allowCritical: false } }, "2026-08-09T12:00:00.000Z");
    saveEntity(sql, "task", task("a", { due: "2026-08-09T13:00:00.000Z" }));
    saveEntity(sql, "task", task("b", { due: "2026-08-09T14:00:00.000Z" }));
    upsertPushSubscription(sql, { endpoint: "https://push.example/a", p256dh: "x", auth: "y" }, "2026-08-09T12:00:00.000Z");
    const items = evaluateAttention(storage, "2026-08-09T12:00:00.000Z").items.filter((item) => item.kind === "upcoming_deadline");
    expect(pushPolicyDecision(sql, items[0]!, "2026-08-09T23:00:00.000Z").reason).toBe("quiet_hours");

    const sender: PushSender = { send: async () => ({ ok: true, status: 201 }) };
    await processPushQueue(storage, "2026-08-09T12:00:00.000Z", sender);
    const sent = database.prepare("SELECT COUNT(*) AS count FROM push_dispatches WHERE status='sent'").get() as { count: number };
    const cancelled = database.prepare("SELECT COUNT(*) AS count FROM push_dispatches WHERE status='cancelled'").get() as { count: number };
    expect(sent.count).toBe(1);
    expect(cancelled.count).toBe(1);
    expect(readAttentionControl(sql).pushSentCount).toBe(1);
    database.close();
  });

  it("retries transient push delivery idempotently without redelivering successful subscriptions", async () => {
    const { database, sql, storage } = harness();
    updateAttentionPreferences(sql, { pushEnabled: true, dailyPushBudget: 5 }, "2026-08-09T12:00:00.000Z");
    saveEntity(sql, "task", task("a", { due: "2026-08-09T13:00:00.000Z" }));
    upsertPushSubscription(sql, { endpoint: "https://push.example/a", p256dh: "x", auth: "y" }, "2026-08-09T12:00:00.000Z");
    evaluateAttention(storage, "2026-08-09T12:00:00.000Z");
    let calls = 0;
    const sender: PushSender = {
      send: async () => {
        calls += 1;
        return calls === 1
          ? { ok: false, status: 503, errorCode: "push_transient", permanent: false }
          : { ok: true, status: 201 };
      },
    };
    await processPushQueue(storage, "2026-08-09T12:00:00.000Z", sender);
    const queued = database.prepare("SELECT next_attempt_at FROM push_dispatches WHERE status='queued'").get() as { next_attempt_at: string };
    expect(queued.next_attempt_at).toBe("2026-08-09T12:00:30.000Z");
    await processPushQueue(storage, "2026-08-09T12:00:30.000Z", sender);
    expect(calls).toBe(2);
    expect(database.prepare("SELECT COUNT(*) AS count FROM push_deliveries").get()).toEqual({ count: 2 });
    expect(database.prepare("SELECT COUNT(*) AS count FROM push_dispatches WHERE status='sent'").get()).toEqual({ count: 1 });
    database.close();
  });

  it("coordinates attention and planning wakeups and queues mutation triggers once", () => {
    const { database, sql, storage } = harness();
    enqueuePlanningChange(sql, { triggerCode: "task_changed", changedFields: ["task.scheduler_projection"] }, "2026-08-09T12:00:00.000Z");
    enqueueAttentionEvaluation(sql, "task_changed", "2026-08-09T12:00:00.000Z");
    expect(nextUnifiedAlarmAt(storage, "2026-08-09T12:00:00.000Z")).toBe("2026-08-09T12:00:02.000Z");
    expect(readAttentionControl(sql).attentionStateVersion).toBe(1);
    database.close();
  });
});

describe("attention preferences", () => {
  it("keeps versioned bounded defaults", () => {
    const { database, sql } = harness();
    const defaults = readAttentionPreferences(sql);
    expect(defaults.version).toBe(1);
    const updated = updateAttentionPreferences(sql, { dailyPushBudget: 999, defaultSnoozeMinutes: 1 }, "2026-08-09T12:00:00.000Z");
    expect(updated.dailyPushBudget).toBe(20);
    expect(updated.defaultSnoozeMinutes).toBe(5);
    database.close();
  });
});