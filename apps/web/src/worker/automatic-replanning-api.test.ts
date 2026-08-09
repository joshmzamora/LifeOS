import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import { enqueuePlanningChange, processPendingPlanning } from "./automatic-replanning";
import { regeneratePersistedPlan, type SchedulerStorage } from "./plan-orchestration";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}
  exec<T extends Record<string, SqlValue>>(query: string, ...bindings: SqlValue[]): SqlCursorLike<T> {
    if (bindings.length === 0) {
      if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(this.database.prepare(query).all() as T[]);
      this.database.exec(query);
      return cursor<T>([]);
    }
    const statement = this.database.prepare(query);
    const parameters = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(statement.all(...parameters) as T[]);
    statement.run(...parameters);
    return cursor<T>([]);
  }
}

function cursor<T>(rows: T[]): SqlCursorLike<T> {
  return { toArray: () => rows, one: () => rows[0]! };
}

class Storage implements SchedulerStorage {
  readonly database = new DatabaseSync(":memory:");
  readonly sql = new NodeSqlExecutor(this.database);
  constructor() {
    ensureLifeOSSchema(this.sql);
    this.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at) VALUES ('planning_preferences', ?, ?)`,
      JSON.stringify({ timezone: "UTC", dayStartsAt: "07:00", dayEndsAt: "22:00", defaultMinimumBreakMinutes: 0 }),
      "2026-08-10T06:00:00.000Z",
    );
  }
  transaction<T>(callback: () => T): T {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = callback();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}

function task(priority: Task["priority"], updatedAt: string): Task {
  return {
    id: "task-a",
    title: "Task A",
    estimatedMinutes: 60,
    priority,
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-10T06:00:00.000Z",
    updatedAt,
  };
}

function save(storage: Storage, value: Task): void {
  storage.sql.exec(
    `INSERT INTO entities (entity_type, id, payload, updated_at)
     VALUES ('task', ?, ?, ?)
     ON CONFLICT (entity_type, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    value.id,
    JSON.stringify(value),
    value.updatedAt,
  );
}

describe("suppressed replan response", () => {
  it("returns the persisted active plan identity instead of a phantom candidate id", () => {
    const storage = new Storage();
    const window = { start: "2026-08-10T07:00:00.000Z", end: "2026-08-10T15:00:00.000Z" };
    save(storage, task("low", "2026-08-10T06:00:00.000Z"));
    const first = regeneratePersistedPlan(storage, { window, asOf: "2026-08-10T06:00:00.000Z" });

    save(storage, task("high", "2026-08-10T06:01:00.000Z"));
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed" }, "2026-08-10T06:01:00.000Z", true);
    const outcome = processPendingPlanning(storage, "2026-08-10T06:01:00.000Z", { window });

    expect(outcome.status).toBe("suppressed");
    expect(outcome.result?.plan.id).toBe(first.plan.id);
    expect(outcome.result?.reusedPreviousPlan).toBe(true);
    storage.database.close();
  });
});
