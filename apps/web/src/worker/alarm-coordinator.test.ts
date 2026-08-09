import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { enqueueAttentionEvaluation } from "./attention";
import { nextUnifiedAlarmAt } from "./alarm-coordinator";
import { writePlanningControl, type PlanningControlState } from "./automatic-replanning";
import type { SchedulerStorage } from "./plan-orchestration";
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
    const params = bindings as Array<string | number | null | Uint8Array>;
    if (/^\s*(SELECT|PRAGMA|WITH)\b/i.test(query)) return cursor(statement.all(...params) as T[]);
    statement.run(...params);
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
      "INSERT INTO system_state (namespace, payload, updated_at) VALUES ('planning_preferences', ?, ?)",
      JSON.stringify({ timezone: "America/Chicago", dayStartsAt: "07:00", dayEndsAt: "22:00", defaultMinimumBreakMinutes: 0 }),
      "2026-08-10T12:00:00.000Z",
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

describe("shared Durable Object alarm coordination", () => {
  it("chooses the earliest pending planning or attention wakeup deterministically", () => {
    const storage = new Storage();
    const planning: PlanningControlState = {
      version: 1,
      planningStateVersion: 1,
      publishedRevision: 0,
      status: "queued",
      lastPublishedUnscheduled: [],
      pending: {
        targetStateVersion: 1,
        firstTriggerAt: "2026-08-10T12:00:00.000Z",
        lastTriggerAt: "2026-08-10T12:00:00.000Z",
        notBefore: "2026-08-10T12:00:05.000Z",
        frozenAsOf: "2026-08-10T12:00:00.000Z",
        triggerCodes: ["task_changed"],
        affectedEntities: [],
        changedFields: ["task.scheduler_projection"],
        retryAttempt: 0,
      },
    };
    writePlanningControl(storage.sql, planning, "2026-08-10T12:00:00.000Z");
    enqueueAttentionEvaluation(storage.sql, "task_changed", "2026-08-10T12:00:00.000Z");

    expect(nextUnifiedAlarmAt(storage, "2026-08-10T12:00:00.000Z")).toBe("2026-08-10T12:00:02.000Z");
    storage.database.close();
  });
});