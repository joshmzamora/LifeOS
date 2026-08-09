import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";
import {
  readActivePlan,
  regeneratePersistedPlan,
  type SchedulerStorage,
} from "./plan-orchestration";

type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

class NodeSqlExecutor implements SqlExecutorLike {
  constructor(private readonly database: DatabaseSync) {}

  exec<T extends Record<string, SqlValue>>(
    query: string,
    ...bindings: SqlValue[]
  ): SqlCursorLike<T> {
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

class NodeSchedulerStorage implements SchedulerStorage {
  readonly sql: NodeSqlExecutor;

  constructor(readonly database: DatabaseSync) {
    this.sql = new NodeSqlExecutor(database);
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

const WINDOW = {
  start: "2026-08-10T07:00:00.000Z",
  end: "2026-08-10T12:00:00.000Z",
};
const AS_OF = "2026-08-10T06:00:00.000Z";

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-09T12:00:00.000Z",
    updatedAt: "2026-08-09T12:00:00.000Z",
    ...overrides,
  };
}

function createStorage(): NodeSchedulerStorage {
  const storage = new NodeSchedulerStorage(new DatabaseSync(":memory:"));
  ensureLifeOSSchema(storage.sql);
  storage.sql.exec(
    `INSERT INTO system_state (namespace, payload, updated_at)
     VALUES ('planning_preferences', ?, ?)`,
    JSON.stringify({
      timezone: "UTC",
      dayStartsAt: "07:00",
      dayEndsAt: "22:00",
      defaultMinimumBreakMinutes: 0,
    }),
    AS_OF,
  );
  return storage;
}

function saveTask(storage: NodeSchedulerStorage, value: Task): void {
  storage.sql.exec(
    `INSERT INTO entities (entity_type, id, payload, updated_at)
     VALUES ('task', ?, ?, ?)
     ON CONFLICT (entity_type, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    value.id,
    JSON.stringify(value),
    value.updatedAt,
  );
}

function scalar(storage: NodeSchedulerStorage, query: string): number {
  return storage.database.prepare(query).get()!["count"] as number;
}

describe("persisted deterministic scheduling", () => {
  it("regenerates idempotently without duplicating the active plan", () => {
    const storage = createStorage();
    saveTask(storage, task("task-a"));

    const first = regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF });
    const second = regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF });

    expect(first.reusedPreviousPlan).toBe(false);
    expect(second.reusedPreviousPlan).toBe(true);
    expect(second.plan.id).toBe(first.plan.id);
    expect(scalar(storage, "SELECT COUNT(*) AS count FROM plans")).toBe(1);
    expect(scalar(storage, "SELECT COUNT(*) AS count FROM planned_blocks")).toBe(first.blocks.length);
    expect(readActivePlan(storage.sql)?.plan.id).toBe(first.plan.id);
    storage.database.close();
  });

  it("reuses the fingerprint when only scheduler-irrelevant task metadata changes", () => {
    const storage = createStorage();
    saveTask(storage, task("task-a", { notes: "before" }));
    const first = regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF });

    saveTask(
      storage,
      task("task-a", {
        notes: "after",
        updatedAt: "2026-08-10T06:30:00.000Z",
      }),
    );
    const second = regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF });

    expect(second.plan.inputFingerprint).toBe(first.plan.inputFingerprint);
    expect(second.reusedPreviousPlan).toBe(true);
    expect(scalar(storage, "SELECT COUNT(*) AS count FROM plans")).toBe(1);
    storage.database.close();
  });

  it("supersedes the prior active plan when scheduler-relevant input changes", () => {
    const storage = createStorage();
    saveTask(storage, task("task-a", { priority: "low" }));
    const first = regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF });

    saveTask(
      storage,
      task("task-a", {
        priority: "high",
        due: "2026-08-10T09:00:00.000Z",
        updatedAt: "2026-08-10T06:15:00.000Z",
      }),
    );
    const second = regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF });

    expect(second.reusedPreviousPlan).toBe(false);
    expect(second.plan.id).not.toBe(first.plan.id);
    expect(storage.database.prepare("SELECT status FROM plans WHERE id = ?").get(first.plan.id)).toEqual({
      status: "superseded",
    });
    expect(storage.database.prepare("SELECT status FROM plans WHERE id = ?").get(second.plan.id)).toEqual({
      status: "active",
    });
    expect(
      storage.database.prepare("SELECT COUNT(*) AS count FROM planned_blocks WHERE plan_id = ? AND state = 'superseded'").get(first.plan.id),
    ).toEqual({ count: first.blocks.length });
    storage.database.close();
  });

  it("rolls back supersession when persistence fails", () => {
    const storage = createStorage();
    saveTask(storage, task("task-a", { priority: "low" }));
    const first = regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF });

    saveTask(
      storage,
      task("task-a", {
        priority: "high",
        due: "2026-08-10T09:00:00.000Z",
        updatedAt: "2026-08-10T06:15:00.000Z",
      }),
    );
    storage.database.exec(`
      CREATE TRIGGER fail_new_plan BEFORE INSERT ON plans
      BEGIN
        SELECT RAISE(ABORT, 'forced plan insert failure');
      END;
    `);

    expect(() =>
      regeneratePersistedPlan(storage, { window: WINDOW, asOf: AS_OF }),
    ).toThrow(/forced plan insert failure/);

    expect(readActivePlan(storage.sql)?.plan.id).toBe(first.plan.id);
    expect(storage.database.prepare("SELECT status FROM plans WHERE id = ?").get(first.plan.id)).toEqual({
      status: "active",
    });
    expect(
      storage.database.prepare("SELECT COUNT(*) AS count FROM planned_blocks WHERE plan_id = ? AND state = 'planned'").get(first.plan.id),
    ).toEqual({ count: first.blocks.length });
    expect(scalar(storage, "SELECT COUNT(*) AS count FROM plans")).toBe(1);
    storage.database.close();
  });
});
