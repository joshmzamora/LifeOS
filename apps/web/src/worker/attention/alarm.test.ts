import type { Task } from "@lifeos/core";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { enqueuePlanningChange } from "../automatic-replanning";
import type { SchedulerStorage } from "../plan-orchestration";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "../schema";
import { processUnifiedAlarm } from "./alarm";
import {
  enqueueAttentionEvaluation,
  nextUnifiedWakeAt,
  processPendingAttention,
  readAttentionItems,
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

function seedAtRiskBlock(storage: Storage): void {
  const value: Task = {
    id: "task-1",
    title: "Task 1",
    estimatedMinutes: 30,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: NOW,
  };
  storage.sql.exec("INSERT INTO entities (entity_type, id, payload, updated_at) VALUES ('task', ?, ?, ?)", value.id, JSON.stringify(value), NOW);
  storage.sql.exec(
    `INSERT INTO plans (id, window_start, window_end, generated_at, scheduler_version, input_fingerprint, status)
     VALUES ('plan-1', '2026-08-09T00:00:00.000Z', '2026-08-10T00:00:00.000Z', ?, 'deterministic-v3', 'fp', 'active')`,
    NOW,
  );
  storage.sql.exec(
    `INSERT INTO planned_blocks (id, plan_id, entity_type, entity_id, start_at, end_at, reason, state)
     VALUES ('block-1', 'plan-1', 'task', 'task-1', '2026-08-09T12:10:00.000Z', '2026-08-09T12:40:00.000Z', NULL, 'planned')`,
  );
}

describe("attention alarm coordination", () => {
  it("resolves an at-risk block after a terminal execution record is committed", () => {
    const storage = new Storage();
    seedAtRiskBlock(storage);
    storage.transaction(() => enqueueAttentionEvaluation(storage.sql, "plan_published", NOW, true));
    processPendingAttention(storage, NOW);
    const item = readAttentionItems(storage.sql).find((candidate) => candidate.kind === "missed_at_risk_block")!;
    expect(item.status).toBe("active");

    storage.sql.exec(
      `INSERT INTO execution_history
       (id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
        status, actual_minutes, metrics, recorded_at, source)
       VALUES ('exec-1', 'task', 'task-1', 'block-1', 'task:task-1', ?, ?, 'completed', 10, NULL, ?, 'user')`,
      "2026-08-09T12:00:30.000Z",
      "2026-08-09T12:01:00.000Z",
      "2026-08-09T12:01:00.000Z",
    );
    storage.transaction(() => enqueueAttentionEvaluation(storage.sql, "execution_completed", "2026-08-09T12:01:00.000Z", true));
    processPendingAttention(storage, "2026-08-09T12:01:00.000Z");
    expect(readAttentionItems(storage.sql, true).find((candidate) => candidate.id === item.id)?.status).toBe("resolved");
  });

  it("selects one alarm wakeup across planning and attention queues", () => {
    const storage = new Storage();
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed", changedFields: ["task"] }, NOW);
    enqueueAttentionEvaluation(storage.sql, "attention_task", "2026-08-09T12:00:01.000Z");
    expect(nextUnifiedWakeAt(storage.sql, NOW)).toBe("2026-08-09T12:00:02.000Z");
  });

  it("runs due attention evaluation through the shared alarm without requiring push configuration", async () => {
    const storage = new Storage();
    const value: Task = {
      id: "overdue",
      title: "Overdue",
      due: "2026-08-09T11:00:00.000Z",
      estimatedMinutes: 30,
      priority: "normal",
      schedulingType: "flexible",
      completed: false,
      createdAt: "2026-08-01T00:00:00.000Z",
      updatedAt: NOW,
    };
    storage.sql.exec("INSERT INTO entities (entity_type, id, payload, updated_at) VALUES ('task', ?, ?, ?)", value.id, JSON.stringify(value), NOW);
    storage.transaction(() => enqueueAttentionEvaluation(storage.sql, "task_changed", NOW, true));
    const result = await processUnifiedAlarm(storage, {}, NOW);
    expect(result.attention.status).toBe("evaluated");
    expect(readAttentionItems(storage.sql).some((item) => item.kind === "overdue_work")).toBe(true);
  });
});
