import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Routine, Task } from "@lifeos/core";
import {
  applyExecutionAction,
  ExecutionTransitionError,
  readActivePlanExecution,
  type ExecutionStorage,
} from "./execution-orchestration";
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
  return {
    toArray: () => rows,
    one: () => {
      if (rows.length !== 1) throw new Error(`Expected one row, received ${rows.length}`);
      return rows[0]!;
    },
  };
}

class NodeExecutionStorage implements ExecutionStorage {
  readonly sql: NodeSqlExecutor;

  constructor(readonly database = new DatabaseSync(":memory:")) {
    this.sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(this.sql);
    this.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at)
       VALUES ('planning_preferences', ?, ?)`,
      JSON.stringify({ timezone: "America/Chicago", dayStartsAt: "07:00", dayEndsAt: "22:00", defaultMinimumBreakMinutes: 0 }),
      "2026-08-09T10:00:00.000Z",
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

function task(id: string): Task {
  return {
    id,
    title: id,
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-09T10:00:00.000Z",
    updatedAt: "2026-08-09T10:00:00.000Z",
  };
}

function routine(id: string): Routine {
  return {
    id,
    title: id,
    preferredWindow: { start: "08:00", end: "10:00" },
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    estimatedMinutes: 60,
    schedulingType: "flexible",
    active: true,
    createdAt: "2026-08-09T10:00:00.000Z",
    updatedAt: "2026-08-09T10:00:00.000Z",
  };
}

function saveEntity(storage: NodeExecutionStorage, entityType: "task" | "routine", entity: Task | Routine): void {
  storage.sql.exec(
    "INSERT INTO entities (entity_type, id, payload, updated_at) VALUES (?, ?, ?, ?)",
    entityType,
    entity.id,
    JSON.stringify(entity),
    entity.updatedAt,
  );
}

function savePlan(storage: NodeExecutionStorage, blocks: Array<{ id: string; entityType: "task" | "routine"; entityId: string; start: string; end: string }>): void {
  storage.sql.exec(
    `INSERT INTO plans (id, window_start, window_end, generated_at, scheduler_version, input_fingerprint, status)
     VALUES ('plan-active', '2026-08-09T05:00:00.000Z', '2026-08-12T05:00:00.000Z', '2026-08-09T10:00:00.000Z', 'test', 'fingerprint', 'active')`,
  );
  for (const block of blocks) {
    storage.sql.exec(
      `INSERT INTO planned_blocks (id, plan_id, entity_type, entity_id, start_at, end_at, reason, state)
       VALUES (?, 'plan-active', ?, ?, ?, ?, NULL, 'planned')`,
      block.id,
      block.entityType,
      block.entityId,
      block.start,
      block.end,
    );
  }
}

function errorCode(action: () => unknown): string | undefined {
  try {
    action();
  } catch (error) {
    return error instanceof ExecutionTransitionError ? error.code : undefined;
  }
  return undefined;
}

describe("planned block execution lifecycle", () => {
  it("rejects invalid lifecycle transitions", () => {
    const storage = new NodeExecutionStorage();
    saveEntity(storage, "task", task("task-a"));
    savePlan(storage, [{ id: "block-a", entityType: "task", entityId: "task-a", start: "2026-08-09T15:00:00.000Z", end: "2026-08-09T16:00:00.000Z" }]);

    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "complete" }, "2026-08-09T15:30:00.000Z"))).toBe("block_not_started");
    applyExecutionAction(storage, { plannedBlockId: "block-a", action: "start" }, "2026-08-09T15:10:00.000Z");
    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "skip" }, "2026-08-09T15:20:00.000Z"))).toBe("started_block_cannot_skip");
    storage.database.close();
  });

  it("makes semantically identical duplicate actions idempotent without duplicate records", () => {
    const storage = new NodeExecutionStorage();
    saveEntity(storage, "task", task("task-a"));
    savePlan(storage, [{ id: "block-a", entityType: "task", entityId: "task-a", start: "2026-08-09T15:00:00.000Z", end: "2026-08-09T16:00:00.000Z" }]);

    const firstStart = applyExecutionAction(storage, { plannedBlockId: "block-a", action: "start" }, "2026-08-09T15:05:00.000Z");
    const duplicateStart = applyExecutionAction(storage, { plannedBlockId: "block-a", action: "start" }, "2026-08-09T15:06:00.000Z");
    const firstComplete = applyExecutionAction(storage, { plannedBlockId: "block-a", action: "complete" }, "2026-08-09T15:45:00.000Z");
    const duplicateComplete = applyExecutionAction(storage, { plannedBlockId: "block-a", action: "complete", actualMinutes: 60 }, "2026-08-09T15:46:00.000Z");

    expect(duplicateStart.idempotent).toBe(true);
    expect(duplicateStart.record.id).toBe(firstStart.record.id);
    expect(duplicateComplete.idempotent).toBe(true);
    expect(duplicateComplete.record.id).toBe(firstComplete.record.id);
    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "complete", actualMinutes: 42 }, "2026-08-09T15:47:00.000Z"))).toBe("terminal_transition");
    expect(storage.database.prepare("SELECT COUNT(*) AS count FROM execution_history").get()).toEqual({ count: 2 });
    storage.database.close();
  });

  it("validates partial duration and only idempotently accepts the same terminal duration", () => {
    const storage = new NodeExecutionStorage();
    saveEntity(storage, "task", task("task-a"));
    savePlan(storage, [{ id: "block-a", entityType: "task", entityId: "task-a", start: "2026-08-09T15:00:00.000Z", end: "2026-08-09T16:00:00.000Z" }]);
    applyExecutionAction(storage, { plannedBlockId: "block-a", action: "start" }, "2026-08-09T15:05:00.000Z");

    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "partial", actualMinutes: 0 }, "2026-08-09T15:20:00.000Z"))).toBe("invalid_partial_duration");
    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "partial", actualMinutes: 60 }, "2026-08-09T15:20:00.000Z"))).toBe("invalid_partial_duration");
    const result = applyExecutionAction(storage, { plannedBlockId: "block-a", action: "partial", actualMinutes: 25 }, "2026-08-09T15:30:00.000Z");
    const duplicate = applyExecutionAction(storage, { plannedBlockId: "block-a", action: "partial", actualMinutes: 25 }, "2026-08-09T15:31:00.000Z");
    expect(result.record).toMatchObject({ status: "partial", actualMinutes: 25, plannedBlockId: "block-a" });
    expect(duplicate).toMatchObject({ idempotent: true, record: { id: result.record.id } });
    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "partial", actualMinutes: 20 }, "2026-08-09T15:32:00.000Z"))).toBe("terminal_transition");
    storage.database.close();
  });

  it("synchronizes completed task state atomically", () => {
    const storage = new NodeExecutionStorage();
    saveEntity(storage, "task", task("task-a"));
    savePlan(storage, [{ id: "block-a", entityType: "task", entityId: "task-a", start: "2026-08-09T15:00:00.000Z", end: "2026-08-09T16:00:00.000Z" }]);
    applyExecutionAction(storage, { plannedBlockId: "block-a", action: "start" }, "2026-08-09T15:05:00.000Z");
    const result = applyExecutionAction(storage, { plannedBlockId: "block-a", action: "complete", actualMinutes: 42 }, "2026-08-09T15:50:00.000Z");

    expect(result.task).toMatchObject({ completed: true, actual: { actualMinutes: 42, startedAt: "2026-08-09T15:05:00.000Z", completedAt: "2026-08-09T15:50:00.000Z" } });
    const persisted = storage.database.prepare("SELECT payload FROM entities WHERE entity_type = 'task' AND id = 'task-a'").get() as { payload: string };
    expect(JSON.parse(persisted.payload)).toMatchObject({ completed: true, actual: { actualMinutes: 42 } });
    storage.database.close();
  });

  it("keeps routine completion isolated to one occurrence", () => {
    const storage = new NodeExecutionStorage();
    saveEntity(storage, "routine", routine("routine-a"));
    savePlan(storage, [
      { id: "routine-day-1", entityType: "routine", entityId: "routine-a", start: "2026-08-09T14:00:00.000Z", end: "2026-08-09T15:00:00.000Z" },
      { id: "routine-day-2", entityType: "routine", entityId: "routine-a", start: "2026-08-10T14:00:00.000Z", end: "2026-08-10T15:00:00.000Z" },
    ]);
    applyExecutionAction(storage, { plannedBlockId: "routine-day-1", action: "start" }, "2026-08-09T14:05:00.000Z");
    applyExecutionAction(storage, { plannedBlockId: "routine-day-1", action: "complete", actualMinutes: 50 }, "2026-08-09T14:55:00.000Z");

    const records = readActivePlanExecution(storage.sql);
    expect(records).toHaveLength(2);
    expect(records.every((record) => record.plannedBlockId === "routine-day-1")).toBe(true);
    expect(records.every((record) => record.occurrenceKey === "routine:routine-a:2026-08-09")).toBe(true);
    const persisted = storage.database.prepare("SELECT payload FROM entities WHERE entity_type = 'routine' AND id = 'routine-a'").get() as { payload: string };
    expect(JSON.parse(persisted.payload).actual).toBeUndefined();
    storage.database.close();
  });

  it("treats an existing cancelled execution record as terminal", () => {
    const storage = new NodeExecutionStorage();
    saveEntity(storage, "task", task("task-a"));
    savePlan(storage, [{ id: "block-a", entityType: "task", entityId: "task-a", start: "2026-08-09T15:00:00.000Z", end: "2026-08-09T16:00:00.000Z" }]);
    storage.sql.exec(
      `INSERT INTO execution_history
       (id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
        status, actual_minutes, metrics, recorded_at, source)
       VALUES ('cancelled-a', 'task', 'task-a', 'block-a', 'task:task-a', NULL,
               '2026-08-09T15:10:00.000Z', 'cancelled', NULL, NULL,
               '2026-08-09T15:10:00.000Z', 'system')`,
    );

    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "start" }, "2026-08-09T15:20:00.000Z"))).toBe("terminal_transition");
    expect(storage.database.prepare("SELECT COUNT(*) AS count FROM execution_history").get()).toEqual({ count: 1 });
    storage.database.close();
  });

  it("rejects execution against a superseded plan block", () => {
    const storage = new NodeExecutionStorage();
    saveEntity(storage, "task", task("task-a"));
    savePlan(storage, [{ id: "block-a", entityType: "task", entityId: "task-a", start: "2026-08-09T15:00:00.000Z", end: "2026-08-09T16:00:00.000Z" }]);
    storage.sql.exec("UPDATE plans SET status = 'superseded' WHERE id = 'plan-active'");
    expect(errorCode(() => applyExecutionAction(storage, { plannedBlockId: "block-a", action: "start" }))).toBe("block_not_active");
    storage.database.close();
  });
});
