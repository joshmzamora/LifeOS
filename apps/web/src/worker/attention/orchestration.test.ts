import type { Task } from "@lifeos/core";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { SchedulerStorage } from "../plan-orchestration";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "../schema";
import {
  applyAttentionAction,
  attentionProjectionChanged,
  enqueueAttentionEvaluation,
  processPendingAttention,
  readAttentionControl,
  readAttentionItems,
  updateAttentionPreferences,
} from "./orchestration";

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
      NOW,
    );
  }
  transaction<T>(callback: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try { const result = callback(); this.database.exec("COMMIT"); return result; }
    catch (error) { this.database.exec("ROLLBACK"); throw error; }
  }
}

const NOW = "2026-08-09T12:00:00.000Z";

function task(id: string, due: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    due,
    estimatedMinutes: 30,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    notes: "original",
    createdAt: "2026-08-01T12:00:00.000Z",
    updatedAt: NOW,
    ...overrides,
  };
}

function saveTask(storage: Storage, value: Task): void {
  storage.sql.exec(
    `INSERT INTO entities (entity_type, id, payload, updated_at) VALUES ('task', ?, ?, ?)
     ON CONFLICT (entity_type, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    value.id,
    JSON.stringify(value),
    value.updatedAt,
  );
}

function evaluate(storage: Storage, at: string, reason = "test"): void {
  storage.transaction(() => enqueueAttentionEvaluation(storage.sql, reason, at, true));
  processPendingAttention(storage, at);
}

describe("attention orchestration", () => {
  it("coalesces changes with a two-second quiet window and ten-second maximum", () => {
    const storage = new Storage();
    const first = enqueueAttentionEvaluation(storage.sql, "task_changed", NOW);
    expect(first.pending?.notBefore).toBe("2026-08-09T12:00:02.000Z");

    const second = enqueueAttentionEvaluation(storage.sql, "event_changed", "2026-08-09T12:00:01.000Z");
    expect(second.pending?.notBefore).toBe("2026-08-09T12:00:03.000Z");
    expect(second.pending?.reasons).toEqual(["event_changed", "task_changed"]);

    const capped = enqueueAttentionEvaluation(storage.sql, "constraint_changed", "2026-08-09T12:00:09.500Z");
    expect(capped.pending?.notBefore).toBe("2026-08-09T12:00:10.000Z");
    expect(capped.attentionStateVersion).toBe(3);
  });

  it("does not treat presentation-only Task notes as attention-relevant", () => {
    const before = task("notes", "2026-08-10T12:00:00.000Z");
    const after = { ...before, notes: "rewritten note", updatedAt: "2026-08-09T12:01:00.000Z" };
    expect(attentionProjectionChanged("task", before, after)).toBe(false);
    expect(attentionProjectionChanged("task", before, { ...after, due: "2026-08-09T14:00:00.000Z" })).toBe(true);
  });

  it("preserves acknowledgement until the condition changes, then reactivates on severity escalation", () => {
    const storage = new Storage();
    const initial = task("deadline", "2026-08-09T20:00:00.000Z");
    saveTask(storage, initial);
    evaluate(storage, NOW);
    const item = readAttentionItems(storage.sql)[0]!;
    expect(item.kind).toBe("upcoming_deadline");
    expect(item.severity).toBe("info");

    storage.transaction(() => applyAttentionAction(storage.sql, { attentionId: item.id, action: "acknowledge" }, "2026-08-09T12:01:00.000Z"));
    evaluate(storage, "2026-08-09T12:02:00.000Z");
    expect(readAttentionItems(storage.sql, true).find((value) => value.id === item.id)?.status).toBe("acknowledged");

    saveTask(storage, { ...initial, due: "2026-08-09T13:00:00.000Z", updatedAt: "2026-08-09T12:03:00.000Z" });
    evaluate(storage, "2026-08-09T12:03:00.000Z", "task_changed");
    const escalated = readAttentionItems(storage.sql).find((value) => value.id === item.id)!;
    expect(escalated.status).toBe("active");
    expect(escalated.severity).toBe("urgent");
  });

  it("keeps snoozed alerts suppressed until expiry and resolves them after execution state completes the Task", () => {
    const storage = new Storage();
    const value = task("work", "2026-08-09T11:00:00.000Z", { priority: "high" });
    saveTask(storage, value);
    evaluate(storage, NOW);
    const item = readAttentionItems(storage.sql)[0]!;
    expect(item.kind).toBe("overdue_work");

    storage.transaction(() => applyAttentionAction(storage.sql, { attentionId: item.id, action: "snooze", minutes: 60 }, "2026-08-09T12:01:00.000Z"));
    evaluate(storage, "2026-08-09T12:30:00.000Z");
    expect(readAttentionItems(storage.sql, true).find((candidate) => candidate.id === item.id)?.status).toBe("snoozed");

    evaluate(storage, "2026-08-09T13:01:01.000Z");
    expect(readAttentionItems(storage.sql).find((candidate) => candidate.id === item.id)?.status).toBe("active");

    saveTask(storage, { ...value, completed: true, updatedAt: "2026-08-09T13:02:00.000Z" });
    evaluate(storage, "2026-08-09T13:02:00.000Z", "execution_completed");
    expect(readAttentionItems(storage.sql, true).find((candidate) => candidate.id === item.id)?.status).toBe("resolved");
  });

  it("retains a single plan-change item for the current published revision across unrelated evaluations", () => {
    const storage = new Storage();
    const planning = {
      version: 1,
      planningStateVersion: 4,
      publishedRevision: 2,
      status: "idle",
      lastPublishedPlanId: "plan-2",
      lastPublishedUnscheduled: [],
      lastChange: {
        previousPlanId: "plan-1",
        planId: "plan-2",
        planningStateVersion: 4,
        publishedRevision: 2,
        evaluatedAt: NOW,
        triggerCodes: ["task_changed"],
        affectedEntities: [{ entityType: "task", entityId: "task-1" }],
        changes: [{ identity: "task:task-1", kind: "moved", entityType: "task", entityId: "task-1", previousStart: "2026-08-09T13:00:00.000Z", previousEnd: "2026-08-09T13:30:00.000Z", nextStart: "2026-08-09T14:00:00.000Z", nextEnd: "2026-08-09T14:30:00.000Z", reasonCodes: ["task_changed"] }],
        unscheduled: [],
      },
    };
    storage.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at) VALUES ('planning_control', ?, ?)`,
      JSON.stringify(planning),
      NOW,
    );
    const control = readAttentionControl(storage.sql);
    expect(control.lastSeenPublishedRevision).toBe(0);
    evaluate(storage, NOW, "plan_published");
    expect(readAttentionItems(storage.sql).filter((item) => item.kind === "plan_changed")).toHaveLength(1);

    evaluate(storage, "2026-08-09T12:05:00.000Z", "unrelated");
    expect(readAttentionItems(storage.sql).filter((item) => item.kind === "plan_changed")).toHaveLength(1);
    expect(readAttentionControl(storage.sql).lastSeenPublishedRevision).toBe(2);
  });

  it("can disable in-app alert kinds through cross-device durable preferences", () => {
    const storage = new Storage();
    updateAttentionPreferences(storage.sql, { enabledKinds: { overdue_work: false }, pushEnabled: true }, NOW);
    saveTask(storage, task("hidden-overdue", "2026-08-09T11:00:00.000Z"));
    evaluate(storage, NOW);
    expect(readAttentionItems(storage.sql).some((item) => item.kind === "overdue_work")).toBe(false);
    expect(readAttentionControl(storage.sql).lastEvaluatedAt).toBe(NOW);
  });
});
