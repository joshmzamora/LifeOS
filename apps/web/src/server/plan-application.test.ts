import type { LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { DEFAULT_SCHEDULER_RULES } from "@lifeos/scheduler";
import { describe, expect, it } from "vitest";
import {
  handleApplyPlanRequest,
  type AppliedEntityUpdate,
  type AppliedPlanRecord,
  type PlanApplicationStore,
} from "./plan-application";
import { createWorkspaceSchedulePlan, type PlanningRequestBody } from "./planning";

const CREATED_AT = "2026-08-01T00:00:00.000Z";
const APPLIED_AT = "2026-08-09T18:40:00.000Z";
const WINDOW = {
  start: "2026-08-10T07:00:00.000Z",
  end: "2026-08-10T12:00:00.000Z",
};
const PLANNING_BODY: PlanningRequestBody = {
  window: WINDOW,
  rules: {
    ...DEFAULT_SCHEDULER_RULES,
    workingWindows: { ...DEFAULT_SCHEDULER_RULES.workingWindows },
  },
};

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Write project brief",
    estimatedMinutes: 60,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function routine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "routine-1",
    title: "Daily reset",
    preferredWindow: { start: "10:30", end: "11:30" },
    daysOfWeek: [1],
    estimatedMinutes: 30,
    schedulingType: "fixed",
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function snapshot(overrides: Partial<LifeOSSnapshot> = {}): LifeOSSnapshot {
  return {
    schemaVersion: 1,
    events: [],
    tasks: [task()],
    routines: [routine()],
    ...overrides,
  };
}

class MemoryPlanStore implements PlanApplicationStore {
  snapshot: LifeOSSnapshot;
  applications = new Map<string, AppliedPlanRecord>();
  commits = 0;
  auditRecords: AppliedPlanRecord[] = [];

  constructor(initial: LifeOSSnapshot) {
    this.snapshot = structuredClone(initial);
  }

  getSnapshot(): LifeOSSnapshot {
    return structuredClone(this.snapshot);
  }

  getAppliedPlan(inputFingerprint: string): AppliedPlanRecord | undefined {
    const record = this.applications.get(inputFingerprint);
    return record ? structuredClone(record) : undefined;
  }

  commitAppliedPlan(record: AppliedPlanRecord, entityUpdates: AppliedEntityUpdate[]): void {
    this.commits += 1;
    this.auditRecords.push(structuredClone(record));
    this.applications.set(record.inputFingerprint, structuredClone(record));
    for (const update of entityUpdates) {
      if (update.entityType === "task") {
        this.snapshot.tasks = this.snapshot.tasks.map((item) =>
          item.id === update.entity.id ? structuredClone(update.entity as Task) : item,
        );
      } else {
        this.snapshot.routines = this.snapshot.routines.map((item) =>
          item.id === update.entity.id ? structuredClone(update.entity as Routine) : item,
        );
      }
    }
  }
}

function preview(initial: LifeOSSnapshot): ReturnType<typeof createWorkspaceSchedulePlan> {
  return createWorkspaceSchedulePlan(initial, PLANNING_BODY);
}

function applyRequest(
  plan: ReturnType<typeof createWorkspaceSchedulePlan>,
  acceptedBlockIds = plan.blocks.map((block) => block.id),
): Request {
  return new Request("https://lifeos.internal/plan/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      window: WINDOW,
      inputFingerprint: plan.inputFingerprint,
      acceptedBlockIds,
    }),
  });
}

async function body(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

describe("apply plan backend", () => {
  it("persists accepted task and routine timings and records one audited application", async () => {
    const initial = snapshot();
    const plan = preview(initial);
    expect(plan.blocks).toHaveLength(2);
    const store = new MemoryPlanStore(initial);

    const response = await handleApplyPlanRequest(
      applyRequest(plan),
      store,
      () => new Date(APPLIED_AT),
    );

    expect(response.status).toBe(200);
    expect(await body(response)).toMatchObject({
      status: "applied",
      inputFingerprint: plan.inputFingerprint,
      acceptedBlockIds: plan.blocks.map((block) => block.id).sort(),
      appliedAt: APPLIED_AT,
    });
    expect(store.commits).toBe(1);
    expect(store.auditRecords).toHaveLength(1);

    const reloaded = store.getSnapshot();
    expect(reloaded.tasks[0].planned).toEqual([
      expect.objectContaining({
        blockId: plan.blocks.find((block) => block.entityType === "task")?.id,
        planFingerprint: plan.inputFingerprint,
        appliedAt: APPLIED_AT,
      }),
    ]);
    expect(reloaded.routines[0].planned).toEqual([
      expect.objectContaining({
        blockId: plan.blocks.find((block) => block.entityType === "routine")?.id,
        occurrenceDate: "2026-08-10",
      }),
    ]);
    expect(reloaded.tasks[0].auditTrail?.at(-1)).toMatchObject({ actor: "scheduler", action: "apply_plan" });
  });

  it("is idempotent for the exact same applied plan and selection", async () => {
    const initial = snapshot();
    const plan = preview(initial);
    const store = new MemoryPlanStore(initial);

    const first = await handleApplyPlanRequest(applyRequest(plan), store, () => new Date(APPLIED_AT));
    const second = await handleApplyPlanRequest(applyRequest(plan), store, () => new Date("2026-08-09T19:00:00.000Z"));

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(await body(second)).toMatchObject({ status: "already_applied", appliedAt: APPLIED_AT });
    expect(store.commits).toBe(1);
    expect(store.auditRecords).toHaveLength(1);
  });

  it("rejects a stale plan when workspace inputs changed after preview", async () => {
    const initial = snapshot();
    const plan = preview(initial);
    const changed = snapshot({
      tasks: [task({ priority: "normal", updatedAt: "2026-08-09T18:39:00.000Z" })],
    });
    const store = new MemoryPlanStore(changed);

    const response = await handleApplyPlanRequest(applyRequest(plan), store, () => new Date(APPLIED_AT));

    expect(response.status).toBe(409);
    expect(await body(response)).toMatchObject({ code: "stale_plan" });
    expect(store.commits).toBe(0);
  });

  it("supports a partial accepted selection and rejects invalid block ids", async () => {
    const initial = snapshot();
    const plan = preview(initial);
    const taskBlock = plan.blocks.find((block) => block.entityType === "task");
    expect(taskBlock).toBeDefined();

    const partialStore = new MemoryPlanStore(initial);
    const partial = await handleApplyPlanRequest(
      applyRequest(plan, [taskBlock!.id]),
      partialStore,
      () => new Date(APPLIED_AT),
    );
    expect(partial.status).toBe(200);
    expect(partialStore.getSnapshot().tasks[0].planned).toHaveLength(1);
    expect(partialStore.getSnapshot().routines[0].planned).toBeUndefined();

    const invalidStore = new MemoryPlanStore(initial);
    const invalid = await handleApplyPlanRequest(
      applyRequest(plan, ["block-not-in-plan"]),
      invalidStore,
      () => new Date(APPLIED_AT),
    );
    expect(invalid.status).toBe(400);
    expect(await body(invalid)).toMatchObject({ code: "invalid_plan_selection" });
    expect(invalidStore.commits).toBe(0);
  });

  it("survives reload and committed timings are not proposed again", async () => {
    const initial = snapshot();
    const plan = preview(initial);
    const store = new MemoryPlanStore(initial);

    const response = await handleApplyPlanRequest(applyRequest(plan), store, () => new Date(APPLIED_AT));
    expect(response.status).toBe(200);

    const reloaded = store.getSnapshot();
    expect(reloaded.tasks[0].planned).toHaveLength(1);
    expect(reloaded.routines[0].planned).toHaveLength(1);

    const nextPlan = createWorkspaceSchedulePlan(reloaded, PLANNING_BODY);
    expect(nextPlan.blocks).toEqual([]);
    expect(nextPlan.unscheduled).toEqual([]);
  });
});
