import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Event, PlannedBlock, Task } from "@lifeos/core";
import type { UnscheduledItem } from "@lifeos/scheduler";
import {
  enqueueAttentionEvaluation,
  evaluateAttention,
  finalizePushDispatch,
  getAttentionItem,
  markPushDispatchSending,
  mutateAttentionItem,
  pushPolicyDecision,
  readAttentionControl,
  readAttentionItems,
  readAttentionPreferences,
  subscriptionAlreadyDelivered,
  updateAttentionPreferences,
  upsertPushSubscription,
  recordPushDelivery,
  duePushDispatches,
} from "./attention";
import { writePlanningControl, type PlanningControlState } from "./automatic-replanning";
import type { SchedulerStorage } from "./plan-orchestration";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";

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
    const parameters = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) {
      return cursor(statement.all(...parameters) as T[]);
    }
    statement.run(...parameters);
    return cursor<T>([]);
  }
}

function cursor<T>(rows: T[]): SqlCursorLike<T> {
  return {
    toArray: () => rows,
    one: () => {
      if (rows.length !== 1) throw new Error(`Expected one row, received ${rows.length}`);
      return rows[0]!;
    },
  };
}

class NodeStorage implements SchedulerStorage {
  readonly sql: NodeSqlExecutor;

  constructor(readonly database = new DatabaseSync(":memory:")) {
    this.sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(this.sql);
    this.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at)
       VALUES ('planning_preferences', ?, ?)`,
      JSON.stringify({ timezone: "America/Chicago", dayStartsAt: "07:00", dayEndsAt: "22:00", defaultMinimumBreakMinutes: 0 }),
      BASE,
    );
  }

  transaction<T>(callback: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const value = callback();
      this.database.exec("COMMIT");
      return value;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

const BASE = "2026-08-10T12:00:00.000Z";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: BASE,
    updatedAt: BASE,
    ...overrides,
  };
}

function event(id: string, start: string, end: string, overrides: Partial<Event> = {}): Event {
  return {
    id,
    title: id,
    start,
    end,
    category: "calendar",
    schedulingType: "fixed",
    createdAt: BASE,
    updatedAt: BASE,
    ...overrides,
  };
}

function saveEntity(storage: NodeStorage, entityType: "task" | "event", value: Task | Event): void {
  storage.sql.exec(
    `INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (entity_type, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    entityType,
    value.id,
    JSON.stringify(value),
    value.updatedAt,
  );
}

function saveActivePlan(storage: NodeStorage, blocks: Array<Pick<PlannedBlock, "id" | "entityType" | "entityId" | "start" | "end">>): void {
  storage.sql.exec(
    `INSERT INTO plans (id, window_start, window_end, generated_at, scheduler_version, input_fingerprint, status)
     VALUES ('plan-1', '2026-08-10T00:00:00.000Z', '2026-08-12T00:00:00.000Z', ?, 'test', 'fp', 'active')`,
    BASE,
  );
  for (const block of blocks) {
    storage.sql.exec(
      `INSERT INTO planned_blocks (id, plan_id, entity_type, entity_id, start_at, end_at, reason, state)
       VALUES (?, 'plan-1', ?, ?, ?, ?, NULL, 'planned')`,
      block.id,
      block.entityType,
      block.entityId,
      block.start,
      block.end,
    );
  }
}

function planningControlWithUnscheduled(item: UnscheduledItem): PlanningControlState {
  return {
    version: 1,
    planningStateVersion: 1,
    publishedRevision: 1,
    status: "idle",
    lastPublishedPlanId: "plan-1",
    lastPublishedUnscheduled: [item],
    lastChange: {
      planId: "plan-1",
      planningStateVersion: 1,
      publishedRevision: 1,
      evaluatedAt: BASE,
      triggerCodes: ["task_changed"],
      affectedEntities: [{ entityType: "task", entityId: item.entityId }],
      changes: [],
      unscheduled: [item],
    },
  };
}

function terminalExecution(storage: NodeStorage, blockId: string, entityId: string, at: string): void {
  storage.sql.exec(
    `INSERT INTO execution_history
     (id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
      status, actual_minutes, metrics, recorded_at, source)
     VALUES (?, 'task', ?, ?, ?, ?, ?, 'completed', 30, NULL, ?, 'user')`,
    `exec:${blockId}`,
    entityId,
    blockId,
    `task:${entityId}`,
    at,
    at,
    at,
  );
}

function kinds(storage: NodeStorage): string[] {
  return readAttentionItems(storage.sql).map((item) => item.kind);
}

describe("deterministic proactive attention", () => {
  it("surfaces deadlines, overdue work, fixed conflicts, preparation, unscheduled priority, plan changes, blocks, and follow-ups deterministically", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("due", { due: "2026-08-11T10:00:00.000Z" }));
    saveEntity(storage, "task", task("overdue", { due: "2026-08-09T10:00:00.000Z", priority: "high" }));
    saveEntity(storage, "task", task("unscheduled", { priority: "high", due: "2026-08-11T18:00:00.000Z" }));
    saveEntity(storage, "task", task("prep", { priority: "high" }));
    saveEntity(storage, "task", task("follow", { priority: "high" }));
    saveEntity(storage, "event", event("meeting-a", "2026-08-10T15:00:00.000Z", "2026-08-10T16:00:00.000Z"));
    saveEntity(storage, "event", event("meeting-b", "2026-08-10T15:30:00.000Z", "2026-08-10T16:30:00.000Z"));
    saveEntity(storage, "event", event("exam", "2026-08-10T17:00:00.000Z", "2026-08-10T18:00:00.000Z", { category: "exam" }));
    storage.sql.exec(
      `INSERT INTO relationships (id, relationship_type, from_type, from_id, to_type, to_id, role, created_at)
       VALUES ('prep-rel', 'related_to', 'task', 'prep', 'event', 'exam', 'preparation', ?),
              ('follow-rel', 'related_to', 'task', 'follow', 'event', 'meeting-a', 'follow_up', ?)`,
      BASE,
      BASE,
    );
    saveActivePlan(storage, [
      { id: "missed", entityType: "task", entityId: "due", start: "2026-08-10T10:00:00.000Z", end: "2026-08-10T11:00:00.000Z" },
      { id: "risk", entityType: "task", entityId: "prep", start: "2026-08-10T12:20:00.000Z", end: "2026-08-10T13:00:00.000Z" },
    ]);
    writePlanningControl(storage.sql, planningControlWithUnscheduled({
      entityType: "task",
      entityId: "unscheduled",
      code: "no_available_capacity",
      message: "No available capacity",
    }), BASE);

    const result = evaluateAttention(storage, BASE);
    expect(result.items.map((item) => item.kind)).toEqual(expect.arrayContaining([
      "upcoming_deadline",
      "overdue_work",
      "schedule_conflict",
      "preparation_needed",
      "unscheduled_high_priority",
      "plan_changed",
      "missed_block",
      "at_risk_block",
      "important_follow_up",
    ]));
    const firstOrder = result.items.map((item) => item.dedupeKey);
    const repeated = evaluateAttention(storage, BASE).items.map((item) => item.dedupeKey);
    expect(repeated).toEqual(firstOrder);
    storage.database.close();
  });

  it("deduplicates repeated evaluation and resolves conditions when state changes", () => {
    const storage = new NodeStorage();
    const overdue = task("overdue", { due: "2026-08-09T10:00:00.000Z", priority: "high" });
    saveEntity(storage, "task", overdue);
    evaluateAttention(storage, BASE);
    evaluateAttention(storage, "2026-08-10T12:01:00.000Z");
    expect(readAttentionItems(storage.sql).filter((item) => item.kind === "overdue_work")).toHaveLength(1);

    saveEntity(storage, "task", { ...overdue, completed: true, updatedAt: "2026-08-10T12:02:00.000Z" });
    evaluateAttention(storage, "2026-08-10T12:02:00.000Z");
    expect(readAttentionItems(storage.sql).some((item) => item.kind === "overdue_work")).toBe(false);
    expect(readAttentionItems(storage.sql, true).find((item) => item.kind === "overdue_work")?.status).toBe("resolved");
    storage.database.close();
  });

  it("persists acknowledgment and snooze cross-device state and reactivates after snooze expiry", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("due", { due: "2026-08-11T10:00:00.000Z" }));
    evaluateAttention(storage, BASE);
    const first = readAttentionItems(storage.sql).find((item) => item.kind === "upcoming_deadline")!;

    const snoozed = storage.transaction(() => mutateAttentionItem(storage.sql, first.id, "snooze", BASE, 30));
    expect(snoozed.status).toBe("snoozed");
    evaluateAttention(storage, "2026-08-10T12:10:00.000Z");
    expect(getAttentionItem(storage.sql, first.id)?.status).toBe("snoozed");
    evaluateAttention(storage, "2026-08-10T12:31:00.000Z");
    expect(getAttentionItem(storage.sql, first.id)?.status).toBe("active");

    const acknowledged = storage.transaction(() => mutateAttentionItem(storage.sql, first.id, "acknowledge", "2026-08-10T12:32:00.000Z"));
    expect(acknowledged.status).toBe("acknowledged");
    evaluateAttention(storage, "2026-08-10T12:40:00.000Z");
    expect(getAttentionItem(storage.sql, first.id)?.status).toBe("acknowledged");
    storage.database.close();
  });

  it("execution completion resolves missed/at-risk block attention without changing another occurrence", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("work"));
    saveActivePlan(storage, [
      { id: "past", entityType: "task", entityId: "work", start: "2026-08-10T10:00:00.000Z", end: "2026-08-10T11:00:00.000Z" },
      { id: "future", entityType: "task", entityId: "work", start: "2026-08-10T12:20:00.000Z", end: "2026-08-10T13:00:00.000Z" },
    ]);
    evaluateAttention(storage, BASE);
    expect(kinds(storage)).toEqual(expect.arrayContaining(["missed_block", "at_risk_block"]));

    terminalExecution(storage, "past", "work", "2026-08-10T12:01:00.000Z");
    evaluateAttention(storage, "2026-08-10T12:01:00.000Z");
    const active = readAttentionItems(storage.sql);
    expect(active.some((item) => item.dedupeKey === "missed_block:block:past")).toBe(false);
    expect(active.some((item) => item.dedupeKey === "at_risk_block:block:future")).toBe(true);
    storage.database.close();
  });

  it("coalesces attention evaluation triggers idempotently within the debounce window", () => {
    const storage = new NodeStorage();
    enqueueAttentionEvaluation(storage.sql, "task_changed", BASE);
    enqueueAttentionEvaluation(storage.sql, "execution_start", "2026-08-10T12:00:00.500Z");
    const control = readAttentionControl(storage.sql);
    expect(control.attentionStateVersion).toBe(2);
    expect(control.status).toBe("queued");
    expect(control.notBefore).toBe("2026-08-10T12:00:02.000Z");
    expect(control.triggerCodes).toEqual(["execution_start", "task_changed"]);
    storage.database.close();
  });

  it("enforces push opt-in, severity floor, quiet hours, and daily budget separately from in-app attention", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("overdue", { due: "2026-08-09T10:00:00.000Z", priority: "high" }));
    evaluateAttention(storage, BASE);
    const item = readAttentionItems(storage.sql).find((value) => value.kind === "overdue_work")!;
    expect(pushPolicyDecision(storage.sql, item, BASE)).toMatchObject({ allowed: false, reason: "disabled" });

    storage.transaction(() => updateAttentionPreferences(storage.sql, {
      pushEnabled: true,
      pushMinSeverity: "warning",
      dailyPushBudget: 1,
      quietHours: { start: "22:00", end: "07:00", allowCritical: false },
    }, BASE));
    expect(pushPolicyDecision(storage.sql, item, BASE).allowed).toBe(true);
    expect(pushPolicyDecision(storage.sql, item, "2026-08-11T04:00:00.000Z")).toMatchObject({ allowed: false, reason: "quiet_hours" });

    const dispatch = duePushDispatches(storage.sql, BASE, 1)[0]!;
    const claimed = storage.transaction(() => markPushDispatchSending(storage.sql, dispatch, BASE))!;
    storage.transaction(() => finalizePushDispatch(storage.sql, claimed, 0, BASE));
    expect(pushPolicyDecision(storage.sql, item, "2026-08-10T13:00:00.000Z")).toMatchObject({ allowed: false, reason: "budget" });
    storage.database.close();
  });

  it("keeps push deliveries idempotent per subscription/attempt and retries transient failures", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("overdue", { due: "2026-08-09T10:00:00.000Z", priority: "high" }));
    evaluateAttention(storage, BASE);
    const dispatch = duePushDispatches(storage.sql, BASE, 1)[0]!;
    const subscription = storage.transaction(() => upsertPushSubscription(storage.sql, {
      endpoint: "https://push.example/subscription",
      p256dh: "test-p256dh",
      auth: "test-auth",
    }, BASE));
    const claimed = storage.transaction(() => markPushDispatchSending(storage.sql, dispatch, BASE))!;
    storage.transaction(() => recordPushDelivery(storage.sql, claimed, subscription, { ok: false, errorCode: "network", permanent: false }, BASE));
    storage.transaction(() => recordPushDelivery(storage.sql, claimed, subscription, { ok: false, errorCode: "network", permanent: false }, BASE));
    const deliveries = storage.database.prepare("SELECT COUNT(*) AS count FROM push_deliveries").get() as { count: number };
    expect(deliveries.count).toBe(1);
    expect(subscriptionAlreadyDelivered(storage.sql, claimed.id, subscription.id)).toBe(false);

    storage.transaction(() => finalizePushDispatch(storage.sql, claimed, 1, BASE));
    const retried = storage.database.prepare("SELECT status, next_attempt_at FROM push_dispatches WHERE id = ?").get(claimed.id) as { status: string; next_attempt_at: string };
    expect(retried.status).toBe("queued");
    expect(retried.next_attempt_at).toBe("2026-08-10T12:00:30.000Z");
    storage.database.close();
  });
});