import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Event, PlannedBlock, Task } from "@lifeos/core";
import {
  createDeterministicScheduler,
  type DeterministicScheduler,
  type SchedulePlan,
} from "@lifeos/scheduler";
import {
  buildPlanChangedExplanation,
  enqueuePlanningChange,
  hasMaterialPlanChange,
  planningStatusView,
  processPendingPlanning,
  readPlanningControl,
  schedulerProjectionChanged,
  type PendingPlanningIntent,
} from "./automatic-replanning";
import { readActivePlan, regeneratePersistedPlan, type SchedulerStorage } from "./plan-orchestration";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "./schema";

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

class NodeStorage implements SchedulerStorage {
  readonly sql: NodeSqlExecutor;

  constructor(readonly database = new DatabaseSync(":memory:")) {
    this.sql = new NodeSqlExecutor(database);
    ensureLifeOSSchema(this.sql);
    this.sql.exec(
      `INSERT INTO system_state (namespace, payload, updated_at)
       VALUES ('planning_preferences', ?, ?)`,
      JSON.stringify({
        timezone: "UTC",
        dayStartsAt: "07:00",
        dayEndsAt: "22:00",
        defaultMinimumBreakMinutes: 0,
      }),
      BASE,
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

const BASE = "2026-08-10T06:00:00.000Z";
const WINDOW = {
  start: "2026-08-10T07:00:00.000Z",
  end: "2026-08-10T15:00:00.000Z",
};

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

function event(id: string, start: string, end: string): Event {
  return {
    id,
    title: id,
    start,
    end,
    category: "calendar",
    schedulingType: "fixed",
    createdAt: BASE,
    updatedAt: BASE,
  };
}

function saveEntity(storage: NodeStorage, entityType: "task" | "event", value: Task | Event): void {
  storage.sql.exec(
    `INSERT INTO entities (entity_type, id, payload, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (entity_type, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    entityType,
    value.id,
    JSON.stringify(value),
    value.updatedAt,
  );
}

function initialPlan(storage: NodeStorage): SchedulePlan {
  return regeneratePersistedPlan(storage, { window: WINDOW, asOf: BASE });
}

function count(storage: NodeStorage, table: string): number {
  return (storage.database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
}

function startRecord(storage: NodeStorage, block: PlannedBlock): void {
  storage.sql.exec(
    `INSERT INTO execution_history
     (id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
      status, actual_minutes, metrics, recorded_at, source)
     VALUES ('started', ?, ?, ?, ?, ?, NULL, 'started', NULL, NULL, ?, 'user')`,
    block.entityType,
    block.entityId,
    block.id,
    block.entityType === "task" ? `task:${block.entityId}` : `routine:${block.entityId}:2026-08-10`,
    "2026-08-10T07:05:00.000Z",
    "2026-08-10T07:05:00.000Z",
  );
}

describe("automatic replanning state machine", () => {
  it("coalesces relevant changes with a 2 second quiet period and 10 second cap", () => {
    const storage = new NodeStorage();
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed", changedFields: ["priority"] }, BASE);
    enqueuePlanningChange(storage.sql, { triggerCode: "event_changed", changedFields: ["start"] }, "2026-08-10T06:00:01.000Z");
    enqueuePlanningChange(storage.sql, { triggerCode: "constraint_changed", changedFields: ["rule"] }, "2026-08-10T06:00:09.500Z");

    const control = readPlanningControl(storage.sql);
    expect(control.planningStateVersion).toBe(3);
    expect(control.pending).toMatchObject({
      targetStateVersion: 3,
      firstTriggerAt: BASE,
      lastTriggerAt: "2026-08-10T06:00:09.500Z",
      notBefore: "2026-08-10T06:00:10.000Z",
      frozenAsOf: "2026-08-10T06:00:09.500Z",
      retryAttempt: 0,
    });
    expect(control.pending?.triggerCodes).toEqual(["constraint_changed", "event_changed", "task_changed"]);
    expect(control.pending?.changedFields).toEqual(["priority", "rule", "start"]);
    storage.database.close();
  });

  it("does not classify presentation-only entity changes as scheduler changes", () => {
    const before = task("task-a", { title: "Before", notes: "old" });
    const presentationOnly = { ...before, title: "After", notes: "new", updatedAt: "2026-08-10T06:01:00.000Z" };
    const priorityChange = { ...presentationOnly, priority: "high" as const };

    expect(schedulerProjectionChanged("task", before, presentationOnly)).toBe(false);
    expect(schedulerProjectionChanged("task", before, priorityChange)).toBe(true);
    expect(schedulerProjectionChanged("course", {
      id: "course-a",
      title: "Course",
      status: "active",
      createdAt: BASE,
      updatedAt: BASE,
    }, null)).toBe(false);
  });

  it("holds a queued replan behind an in-progress execution barrier", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("task-a"));
    const first = initialPlan(storage);
    startRecord(storage, first.blocks[0]!);
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed" }, "2026-08-10T07:06:00.000Z", true);

    const outcome = processPendingPlanning(storage, "2026-08-10T07:06:00.000Z", { window: WINDOW });
    expect(outcome.status).toBe("barrier");
    expect(readActivePlan(storage.sql)?.plan.id).toBe(first.plan.id);
    expect(planningStatusView(storage.sql)).toMatchObject({ status: "queued", publishedRevision: 0 });
    storage.database.close();
  });

  it("releases the execution barrier after a terminal event and evaluates the merged intent", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("task-a"));
    const first = initialPlan(storage);
    const block = first.blocks[0]!;
    startRecord(storage, block);
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed" }, "2026-08-10T07:06:00.000Z", true);
    expect(processPendingPlanning(storage, "2026-08-10T07:06:00.000Z", { window: WINDOW }).status).toBe("barrier");

    storage.sql.exec(
      `INSERT INTO execution_history
       (id, entity_type, entity_id, planned_block_id, occurrence_key, started_at, ended_at,
        status, actual_minutes, metrics, recorded_at, source)
       VALUES ('completed', 'task', 'task-a', ?, 'task:task-a', '2026-08-10T07:05:00.000Z',
               '2026-08-10T07:30:00.000Z', 'completed', 25, NULL, '2026-08-10T07:30:00.000Z', 'user')`,
      block.id,
    );
    enqueuePlanningChange(storage.sql, {
      triggerCode: "execution_completed",
      affectedEntities: [{ entityType: "execution", entityId: "task-a", occurrenceKey: "task:task-a" }],
    }, "2026-08-10T07:30:00.000Z", true);

    const outcome = processPendingPlanning(storage, "2026-08-10T07:30:00.000Z", { window: WINDOW });
    expect(outcome.status).not.toBe("barrier");
    expect(outcome.planning.status).toBe("idle");
    storage.database.close();
  });

  it("rejects a stale scheduler candidate when planning state advances during evaluation", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("task-a"));
    initialPlan(storage);
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed" }, "2026-08-10T06:01:00.000Z", true);

    const baseScheduler = createDeterministicScheduler();
    const mutatingScheduler: DeterministicScheduler = {
      createPlan(input) {
        const result = baseScheduler.createPlan(input);
        enqueuePlanningChange(storage.sql, { triggerCode: "constraint_changed" }, "2026-08-10T06:01:01.000Z", true);
        return result;
      },
    };

    const outcome = processPendingPlanning(storage, "2026-08-10T06:01:00.000Z", { window: WINDOW }, mutatingScheduler);
    expect(outcome.status).toBe("stale");
    expect(readPlanningControl(storage.sql).planningStateVersion).toBe(2);
    expect(readPlanningControl(storage.sql).pending?.targetStateVersion).toBe(2);
    storage.database.close();
  });

  it("retries transient scheduler failures with a frozen asOf and deterministic delay", () => {
    const storage = new NodeStorage();
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed" }, "2026-08-10T06:02:00.000Z", true);
    const failingScheduler: DeterministicScheduler = {
      createPlan() {
        throw new Error("transient scheduler failure");
      },
    };

    const outcome = processPendingPlanning(storage, "2026-08-10T06:02:00.000Z", { window: WINDOW }, failingScheduler);
    expect(outcome).toMatchObject({
      status: "retry_scheduled",
      scheduleAt: "2026-08-10T06:02:02.000Z",
    });
    expect(readPlanningControl(storage.sql).pending).toMatchObject({
      frozenAsOf: "2026-08-10T06:02:00.000Z",
      retryAttempt: 1,
      notBefore: "2026-08-10T06:02:02.000Z",
    });
    storage.database.close();
  });

  it("suppresses a new immutable plan when relevant input changes but material placement does not", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("task-a", { priority: "low" }));
    const first = initialPlan(storage);
    saveEntity(storage, "task", task("task-a", { priority: "high", updatedAt: "2026-08-10T06:01:00.000Z" }));
    enqueuePlanningChange(storage.sql, { triggerCode: "task_changed", changedFields: ["priority"] }, "2026-08-10T06:01:00.000Z", true);

    const outcome = processPendingPlanning(storage, "2026-08-10T06:01:00.000Z", { window: WINDOW });
    expect(outcome.status).toBe("suppressed");
    expect(count(storage, "plans")).toBe(1);
    expect(readActivePlan(storage.sql)?.plan.id).toBe(first.plan.id);
    expect(outcome.planning).toMatchObject({ publishedRevision: 0, status: "idle" });
    expect(outcome.planning.lastEvaluation?.changed).toBe(false);
    storage.database.close();
  });

  it("publishes a new revision and deterministic explanation when material placement changes", () => {
    const storage = new NodeStorage();
    saveEntity(storage, "task", task("task-b"));
    saveEntity(storage, "task", task("task-a"));
    const first = initialPlan(storage);
    const firstStart = first.blocks[0]!.start;
    saveEntity(storage, "event", event("event-a", firstStart, new Date(Date.parse(firstStart) + 60 * 60_000).toISOString()));
    enqueuePlanningChange(storage.sql, {
      triggerCode: "event_changed",
      affectedEntities: [{ entityType: "event", entityId: "event-a" }],
      changedFields: ["event.start", "event.end"],
    }, "2026-08-10T06:01:00.000Z", true);

    const outcome = processPendingPlanning(storage, "2026-08-10T06:01:00.000Z", { window: WINDOW });
    expect(outcome.status).toBe("published");
    expect(outcome.planning.publishedRevision).toBe(1);
    expect(outcome.planning.lastChange?.previousPlanId).toBe(first.plan.id);
    expect(outcome.planning.lastChange?.triggerCodes).toEqual(["event_changed"]);
    expect(outcome.planning.lastChange?.changes.map((change) => change.identity)).toEqual(
      [...(outcome.planning.lastChange?.changes.map((change) => change.identity) ?? [])].sort(),
    );
    expect(readActivePlan(storage.sql)?.plan.id).not.toBe(first.plan.id);
    storage.database.close();
  });

  it("orders plan-change explanations independently of trigger and block input order", () => {
    const pending: PendingPlanningIntent = {
      targetStateVersion: 7,
      firstTriggerAt: BASE,
      lastTriggerAt: BASE,
      notBefore: BASE,
      frozenAsOf: BASE,
      triggerCodes: ["task_changed", "event_changed"],
      affectedEntities: [
        { entityType: "task", entityId: "z" },
        { entityType: "event", entityId: "a" },
      ],
      changedFields: [],
      retryAttempt: 0,
    };
    const previous = {
      plan: {
        id: "plan-old",
        windowStart: WINDOW.start,
        windowEnd: WINDOW.end,
        generatedAt: BASE,
        schedulerVersion: "test",
        inputFingerprint: "old",
        status: "active" as const,
      },
      blocks: [
        { id: "old-z", planId: "plan-old", entityType: "task" as const, entityId: "z", start: "2026-08-10T09:00:00.000Z", end: "2026-08-10T10:00:00.000Z", state: "planned" as const },
        { id: "old-a", planId: "plan-old", entityType: "task" as const, entityId: "a", start: "2026-08-10T07:00:00.000Z", end: "2026-08-10T08:00:00.000Z", state: "planned" as const },
      ],
    };
    const candidate: SchedulePlan = {
      plan: { ...previous.plan, id: "plan-new", inputFingerprint: "new" },
      blocks: [
        { id: "new-z", planId: "plan-new", entityType: "task", entityId: "z", start: "2026-08-10T10:00:00.000Z", end: "2026-08-10T11:00:00.000Z", state: "planned" },
        { id: "new-a", planId: "plan-new", entityType: "task", entityId: "a", start: "2026-08-10T08:00:00.000Z", end: "2026-08-10T09:00:00.000Z", state: "planned" },
      ],
      unscheduled: [],
      unscheduledEntityIds: [],
      diagnostics: [],
      reusedPreviousPlan: false,
    };

    expect(hasMaterialPlanChange(previous, candidate, [], "UTC")).toBe(true);
    const explanation = buildPlanChangedExplanation(previous, candidate, pending, "UTC", 3);
    expect(explanation.triggerCodes).toEqual(["event_changed", "task_changed"]);
    expect(explanation.affectedEntities.map((item) => `${item.entityType}:${item.entityId}`)).toEqual(["event:a", "task:z"]);
    expect(explanation.changes.map((item) => item.identity)).toEqual(["task:a", "task:z"]);
  });
});
