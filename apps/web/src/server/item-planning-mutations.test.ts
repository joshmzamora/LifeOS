import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { editTaskEntity } from "../lib/items/item-operations";
import {
  handleApplyPlanRequest,
  type AppliedEntityUpdate,
  type AppliedPlanRecord,
  type PlanApplicationStore,
} from "./plan-application";
import { prepareEntityDelete, prepareEntitySave } from "./entity-mutation-invalidation";
import { createWorkspaceSchedulePlan, type PlanningRequestBody } from "./planning";

const CREATED_AT = "2026-08-09T18:00:00.000Z";
const MUTATED_AT = "2026-08-09T19:00:00.000Z";
const WINDOW = { start: "2026-08-10T07:00:00.000Z", end: "2026-08-10T12:00:00.000Z" };
const BODY: PlanningRequestBody = {
  window: WINDOW,
  rules: { dayStartsAt: "07:00", dayEndsAt: "12:00", minimumBreakMinutes: 0, workingWindows: {} },
};

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Focused work",
    estimatedMinutes: 60,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Class",
    start: "2026-08-10T09:00:00.000Z",
    end: "2026-08-10T10:00:00.000Z",
    category: "Class",
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function snapshot(overrides: Partial<LifeOSSnapshot> = {}): LifeOSSnapshot {
  return { events: [], tasks: [], routines: [], schemaVersion: 1, ...overrides };
}

function withSave(
  current: LifeOSSnapshot,
  entityType: "event" | "task",
  entity: Event | Task,
): LifeOSSnapshot {
  const prepared = prepareEntitySave(current, entityType, entity, MUTATED_AT);
  let next: LifeOSSnapshot = {
    ...current,
    tasks: current.tasks.map((item) =>
      prepared.invalidated.find((update) => update.entityType === "task" && update.entity.id === item.id)?.entity as Task ?? item,
    ),
    routines: current.routines.map((item) =>
      prepared.invalidated.find((update) => update.entityType === "routine" && update.entity.id === item.id)?.entity as Routine ?? item,
    ),
  };
  if (entityType === "task") {
    next = { ...next, tasks: next.tasks.map((item) => item.id === entity.id ? prepared.entity as Task : item) };
  } else {
    next = { ...next, events: next.events.map((item) => item.id === entity.id ? prepared.entity as Event : item) };
  }
  return next;
}

function withDelete(current: LifeOSSnapshot, entityType: "event" | "task", id: string): LifeOSSnapshot {
  const invalidated = prepareEntityDelete(current, entityType, id, MUTATED_AT);
  return {
    ...current,
    events: entityType === "event" ? current.events.filter((item) => item.id !== id) : current.events,
    tasks: current.tasks
      .filter((item) => entityType !== "task" || item.id !== id)
      .map((item) => invalidated.find((update) => update.entityType === "task" && update.entity.id === item.id)?.entity as Task ?? item),
    routines: current.routines.map((item) =>
      invalidated.find((update) => update.entityType === "routine" && update.entity.id === item.id)?.entity as Routine ?? item,
    ),
  };
}

class MemoryStore implements PlanApplicationStore {
  applied = new Map<string, AppliedPlanRecord>();
  constructor(public current: LifeOSSnapshot) {}
  getSnapshot() { return this.current; }
  getAppliedPlan(inputFingerprint: string) { return this.applied.get(inputFingerprint); }
  commitAppliedPlan(record: AppliedPlanRecord, updates: AppliedEntityUpdate[]) {
    this.applied.set(record.inputFingerprint, record);
    for (const update of updates) {
      if (update.entityType === "task") {
        this.current = { ...this.current, tasks: this.current.tasks.map((item) => item.id === update.entity.id ? update.entity as Task : item) };
      } else {
        this.current = { ...this.current, routines: this.current.routines.map((item) => item.id === update.entity.id ? update.entity as Routine : item) };
      }
    }
  }
}

function applyRequest(plan: ReturnType<typeof createWorkspaceSchedulePlan>): Request {
  return new Request("https://lifeos.internal/plan/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      window: WINDOW,
      rules: BODY.rules,
      inputFingerprint: plan.inputFingerprint,
      acceptedBlockIds: plan.blocks.map((block) => block.id),
    }),
  });
}

describe("scheduler behavior after task/event mutations", () => {
  it("replans an edited task after its committed timing is invalidated", () => {
    const initial = snapshot({ tasks: [task()] });
    const firstPlan = createWorkspaceSchedulePlan(initial, BODY);
    const block = firstPlan.blocks[0];
    const committed = task({
      planned: [{
        blockId: block.id,
        start: block.start,
        end: block.end,
        planFingerprint: firstPlan.inputFingerprint,
        appliedAt: CREATED_AT,
      }],
    });
    const committedSnapshot = snapshot({ tasks: [committed] });
    expect(createWorkspaceSchedulePlan(committedSnapshot, BODY).blocks).toEqual([]);

    const edited = editTaskEntity(committed, {
      title: committed.title,
      due: committed.due,
      estimatedMinutes: 90,
      priority: committed.priority,
      schedulingType: committed.schedulingType,
      completed: false,
      notes: committed.notes,
    }, MUTATED_AT);
    const afterEdit = withSave(committedSnapshot, "task", edited);
    const replanned = createWorkspaceSchedulePlan(afterEdit, BODY);

    expect(replanned.blocks).toHaveLength(1);
    expect(replanned.blocks[0].entityId).toBe("task-1");
    expect(Date.parse(replanned.blocks[0].end) - Date.parse(replanned.blocks[0].start)).toBe(90 * 60 * 1000);
  });

  it("moves replanned work around an edited event and frees capacity after event deletion", () => {
    const initial = snapshot({ events: [event()], tasks: [task()] });
    const original = createWorkspaceSchedulePlan(initial, BODY);
    expect(original.blocks).toHaveLength(1);

    const movedEvent = event({
      start: original.blocks[0].start,
      end: original.blocks[0].end,
      updatedAt: MUTATED_AT,
    });
    const afterMove = withSave(initial, "event", movedEvent);
    const movedPlan = createWorkspaceSchedulePlan(afterMove, BODY);
    expect(movedPlan.blocks).toHaveLength(1);
    expect(movedPlan.blocks[0].start).not.toBe(original.blocks[0].start);

    const afterDelete = withDelete(afterMove, "event", "event-1");
    const freedPlan = createWorkspaceSchedulePlan(afterDelete, BODY);
    expect(freedPlan.blocks).toHaveLength(1);
    expect(freedPlan.blocks[0].start).toBe(WINDOW.start);
  });

  it("rejects previews as stale after a task scheduling edit or event deletion", async () => {
    const initial = snapshot({ events: [event()], tasks: [task()] });
    const preview = createWorkspaceSchedulePlan(initial, BODY);
    expect(preview.blocks.length).toBeGreaterThan(0);

    const editedTask = editTaskEntity(initial.tasks[0], {
      title: initial.tasks[0].title,
      due: initial.tasks[0].due,
      estimatedMinutes: 90,
      priority: initial.tasks[0].priority,
      schedulingType: initial.tasks[0].schedulingType,
      completed: false,
      notes: initial.tasks[0].notes,
    }, MUTATED_AT);
    const taskStore = new MemoryStore(withSave(initial, "task", editedTask));
    const taskResponse = await handleApplyPlanRequest(applyRequest(preview), taskStore);
    expect(taskResponse.status).toBe(409);
    expect(await taskResponse.json()).toMatchObject({ code: "stale_plan" });

    const eventStore = new MemoryStore(withDelete(initial, "event", "event-1"));
    const eventResponse = await handleApplyPlanRequest(applyRequest(preview), eventStore);
    expect(eventResponse.status).toBe(409);
    expect(await eventResponse.json()).toMatchObject({ code: "stale_plan" });
  });
});
