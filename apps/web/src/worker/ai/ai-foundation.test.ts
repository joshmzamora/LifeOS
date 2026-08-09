import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import {
  AIContractError,
  validateAIProposalDraft,
  type AIProposalDraft,
} from "./contracts";
import {
  applyAIProposal,
  approveAIProposal,
  createAIProposal,
  readAIProposal,
  rejectAIProposal,
} from "./proposals";
import {
  assembleAIContext,
  getEntitiesTool,
  getExecutionSummaryTool,
  previewScheduleImpact,
} from "./tools";
import { planningStatusView } from "../automatic-replanning";
import { regeneratePersistedPlan, type SchedulerStorage } from "../plan-orchestration";
import { ensureLifeOSSchema, type SqlCursorLike, type SqlExecutorLike } from "../schema";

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
const LATER = "2026-08-10T06:05:00.000Z";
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

function saveTask(storage: NodeStorage, value: Task): void {
  storage.sql.exec(
    `INSERT INTO entities (entity_type, id, payload, updated_at)
     VALUES ('task', ?, ?, ?)
     ON CONFLICT (entity_type, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
    value.id,
    JSON.stringify(value),
    value.updatedAt,
  );
}

function updatePriorityDraft(ids: string[]): AIProposalDraft {
  return {
    schemaVersion: 1,
    title: "Prioritize urgent work",
    rationale: "These tasks should receive higher deterministic scheduling priority.",
    assumptions: [],
    mutations: ids.map((id) => ({
      type: "update_entity" as const,
      entityType: "task" as const,
      entityId: id,
      expectedUpdatedAt: BASE,
      changes: { priority: "high" },
    })),
  };
}

function scalar(storage: NodeStorage, query: string): number {
  return Number((storage.database.prepare(query).get() as { count: number }).count);
}

function storedTask(storage: NodeStorage, id: string): Task {
  const row = storage.database
    .prepare("SELECT payload FROM entities WHERE entity_type = 'task' AND id = ?")
    .get(id) as { payload: string };
  return JSON.parse(row.payload) as Task;
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
    throw new Error("Expected operation to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(AIContractError);
    expect((error as AIContractError).code).toBe(code);
  }
}

describe("AI contracts and bounded tools", () => {
  it("rejects ownership selectors and mutation types outside the explicit domain vocabulary", () => {
    expectCode(
      () =>
        validateAIProposalDraft({
          schemaVersion: 1,
          title: "Bad proposal",
          rationale: "Attempts to select another user.",
          assumptions: [],
          userId: "user_other",
          mutations: [{ type: "update_plan", planId: "plan-other" }],
        }),
      "ownership_selector_forbidden",
    );

    expectCode(
      () =>
        validateAIProposalDraft({
          schemaVersion: 1,
          title: "Bad proposal",
          rationale: "Attempts to edit persisted scheduling output.",
          assumptions: [],
          mutations: [{ type: "update_plan", planId: "plan-1" }],
        }),
      "unsupported_mutation",
    );
  });

  it("bounds entity and execution-history reads", () => {
    const storage = new NodeStorage();
    for (let index = 0; index < 60; index += 1) saveTask(storage, task(`task-${index}`));

    const result = getEntitiesTool(storage.sql, { entityTypes: ["task"], limit: 50 });
    expect(result.items).toHaveLength(50);
    expect(result.truncated).toBe(true);
    expectCode(() => getEntitiesTool(storage.sql, { entityTypes: ["task"], limit: 51 }), "tool_bound_exceeded");
    expectCode(() => getExecutionSummaryTool(storage.sql, { days: 31 }, BASE), "tool_bound_exceeded");
    storage.database.close();
  });

  it("assembles versioned provider-independent context without ownership selectors", () => {
    const storage = new NodeStorage();
    saveTask(storage, task("task-a"));
    regeneratePersistedPlan(storage, { window: WINDOW, asOf: BASE });

    const context = assembleAIContext(storage, "help_prioritize", BASE);
    expect(context.contextVersion).toBe("lifeos-context-planning-v1");
    expect(context.prompt.version).toBe("1");
    expect(context.capability.allowedTools).toContain("preview_schedule_impact");
    expect(JSON.stringify(context)).not.toContain("userId");
    expect(JSON.stringify(context)).not.toContain("workspaceId");
    storage.database.close();
  });
});

describe("AI schedule preview", () => {
  it("runs hypothetical mutations through the deterministic scheduler without persistence", () => {
    const storage = new NodeStorage();
    saveTask(storage, task("task-a"));
    regeneratePersistedPlan(storage, { window: WINDOW, asOf: BASE });
    const before = {
      entities: scalar(storage, "SELECT COUNT(*) AS count FROM entities"),
      plans: scalar(storage, "SELECT COUNT(*) AS count FROM plans"),
      audits: scalar(storage, "SELECT COUNT(*) AS count FROM audit_history"),
      planning: planningStatusView(storage.sql),
    };

    const preview = previewScheduleImpact(
      storage,
      [
        {
          type: "create_entity",
          entityType: "task",
          entity: task("task-preview", { priority: "high" }),
        },
      ],
      LATER,
    );

    expect(preview.blocks.some((block) => block.entityId === "task-preview")).toBe(true);
    expect(scalar(storage, "SELECT COUNT(*) AS count FROM entities")).toBe(before.entities);
    expect(scalar(storage, "SELECT COUNT(*) AS count FROM plans")).toBe(before.plans);
    expect(scalar(storage, "SELECT COUNT(*) AS count FROM audit_history")).toBe(before.audits);
    expect(planningStatusView(storage.sql)).toEqual(before.planning);
    storage.database.close();
  });
});

describe("durable reviewed AI proposals", () => {
  it("rejects stale proposals before approval", () => {
    const storage = new NodeStorage();
    saveTask(storage, task("task-a"));
    regeneratePersistedPlan(storage, { window: WINDOW, asOf: BASE });
    const proposal = createAIProposal(
      storage,
      { capabilityId: "help_prioritize", draft: updatePriorityDraft(["task-a"]) },
      LATER,
    );

    saveTask(storage, task("task-a", { title: "changed after proposal", updatedAt: "2026-08-10T06:06:00.000Z" }));
    expectCode(() => approveAIProposal(storage, proposal.id, "2026-08-10T06:07:00.000Z"), "proposal_stale");
    expect(readAIProposal(storage.sql, proposal.id)?.status).toBe("pending_review");
    storage.database.close();
  });

  it("rolls back every mutation when a multi-mutation apply fails", () => {
    const storage = new NodeStorage();
    saveTask(storage, task("task-a"));
    saveTask(storage, task("task-b"));
    regeneratePersistedPlan(storage, { window: WINDOW, asOf: BASE });
    const proposal = createAIProposal(
      storage,
      { capabilityId: "help_prioritize", draft: updatePriorityDraft(["task-a", "task-b"]) },
      LATER,
    );
    approveAIProposal(storage, proposal.id, "2026-08-10T06:06:00.000Z");
    const versionBefore = planningStatusView(storage.sql).planningStateVersion;

    storage.database.exec(`
      CREATE TRIGGER fail_task_b BEFORE UPDATE OF payload ON entities
      WHEN OLD.id = 'task-b'
      BEGIN
        SELECT RAISE(ABORT, 'forced AI mutation failure');
      END;
    `);

    expect(() => applyAIProposal(storage, proposal.id, "2026-08-10T06:07:00.000Z")).toThrow(/forced AI mutation failure/);
    expect(storedTask(storage, "task-a").priority).toBe("normal");
    expect(storedTask(storage, "task-b").priority).toBe("normal");
    expect(readAIProposal(storage.sql, proposal.id)?.status).toBe("approved");
    expect(planningStatusView(storage.sql).planningStateVersion).toBe(versionBefore);
    storage.database.close();
  });

  it("applies once idempotently and emits one automatic replan for multiple mutations", () => {
    const storage = new NodeStorage();
    saveTask(storage, task("task-a"));
    saveTask(storage, task("task-b"));
    regeneratePersistedPlan(storage, { window: WINDOW, asOf: BASE });
    const proposal = createAIProposal(
      storage,
      { capabilityId: "help_prioritize", draft: updatePriorityDraft(["task-a", "task-b"]) },
      LATER,
    );
    approveAIProposal(storage, proposal.id, "2026-08-10T06:06:00.000Z");
    const beforeVersion = planningStatusView(storage.sql).planningStateVersion;

    const first = applyAIProposal(storage, proposal.id, "2026-08-10T06:07:00.000Z");
    const afterFirst = planningStatusView(storage.sql);
    const second = applyAIProposal(storage, proposal.id, "2026-08-10T06:08:00.000Z");
    const afterSecond = planningStatusView(storage.sql);

    expect(first.idempotent).toBe(false);
    expect(first.replanEnqueued).toBe(true);
    expect(second.idempotent).toBe(true);
    expect(second.replanEnqueued).toBe(false);
    expect(afterFirst.planningStateVersion).toBe(beforeVersion + 1);
    expect(afterSecond.planningStateVersion).toBe(afterFirst.planningStateVersion);
    expect(storedTask(storage, "task-a").priority).toBe("high");
    expect(storedTask(storage, "task-b").priority).toBe("high");
    expect(readAIProposal(storage.sql, proposal.id)?.status).toBe("applied");
    storage.database.close();
  });

  it("requires explicit approval and makes rejection idempotent", () => {
    const storage = new NodeStorage();
    saveTask(storage, task("task-a"));
    const proposal = createAIProposal(
      storage,
      { capabilityId: "help_prioritize", draft: updatePriorityDraft(["task-a"]) },
      LATER,
    );

    expectCode(() => applyAIProposal(storage, proposal.id, "2026-08-10T06:06:00.000Z"), "proposal_not_approved");
    const first = rejectAIProposal(storage, proposal.id, "2026-08-10T06:07:00.000Z");
    const second = rejectAIProposal(storage, proposal.id, "2026-08-10T06:08:00.000Z");
    expect(first.idempotent).toBe(false);
    expect(second.idempotent).toBe(true);
    expect(readAIProposal(storage.sql, proposal.id)?.status).toBe("rejected");
    storage.database.close();
  });
});
