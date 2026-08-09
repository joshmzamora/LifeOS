import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { prepareEntityDelete, prepareEntitySave } from "./entity-mutation-invalidation";

const CREATED_AT = "2026-08-09T18:00:00.000Z";
const UPDATED_AT = "2026-08-09T19:00:00.000Z";
const PLAN_A = "aaaaaaaaaaaaaaaa";
const PLAN_B = "bbbbbbbbbbbbbbbb";

function planned(blockId: string, fingerprint: string, start: string) {
  return {
    blockId,
    start,
    end: new Date(Date.parse(start) + 30 * 60 * 1000).toISOString(),
    planFingerprint: fingerprint,
    appliedAt: CREATED_AT,
  };
}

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
    planned: [planned("task-a", PLAN_A, "2026-08-10T09:00:00.000Z")],
    ...overrides,
  };
}

function routine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "routine-1",
    title: "Morning reset",
    preferredWindow: { start: "07:00", end: "08:00" },
    daysOfWeek: [1],
    estimatedMinutes: 30,
    schedulingType: "fixed",
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    planned: [
      planned("routine-a", PLAN_A, "2026-08-10T07:00:00.000Z"),
      planned("routine-b", PLAN_B, "2026-08-11T07:00:00.000Z"),
    ],
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Class",
    start: "2026-08-10T10:00:00.000Z",
    end: "2026-08-10T11:00:00.000Z",
    category: "Class",
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function snapshot(): LifeOSSnapshot {
  return { events: [event()], tasks: [task()], routines: [routine()], schemaVersion: 1 };
}

describe("entity mutation committed-plan invalidation", () => {
  it("clears the edited task and sibling blocks from the same applied plan", () => {
    const current = snapshot();
    const edited = task({ estimatedMinutes: 90, updatedAt: UPDATED_AT });
    const prepared = prepareEntitySave(current, "task", edited, UPDATED_AT);

    expect((prepared.entity as Task).planned).toBeUndefined();
    expect(prepared.invalidated).toEqual([
      expect.objectContaining({
        entityType: "routine",
        entity: expect.objectContaining({
          id: "routine-1",
          planned: [expect.objectContaining({ planFingerprint: PLAN_B })],
        }),
      }),
    ]);
  });

  it("leaves committed timing intact for event metadata edits but clears all committed timing for scheduling edits", () => {
    const current = snapshot();
    const renamed = prepareEntitySave(
      current,
      "event",
      event({ title: "Renamed class", updatedAt: UPDATED_AT }),
      UPDATED_AT,
    );
    expect(renamed.invalidated).toEqual([]);

    const moved = prepareEntitySave(
      current,
      "event",
      event({ start: "2026-08-10T09:00:00.000Z", end: "2026-08-10T10:00:00.000Z", updatedAt: UPDATED_AT }),
      UPDATED_AT,
    );
    expect(moved.invalidated).toHaveLength(2);
    expect(moved.invalidated.every((update) => update.entity.planned === undefined)).toBe(true);
  });

  it("invalidates committed plans on event deletion and the deleted task's applied plan on task deletion", () => {
    const current = snapshot();
    const eventDelete = prepareEntityDelete(current, "event", "event-1", UPDATED_AT);
    expect(eventDelete).toHaveLength(2);
    expect(eventDelete.every((update) => update.entity.planned === undefined)).toBe(true);

    const taskDelete = prepareEntityDelete(current, "task", "task-1", UPDATED_AT);
    expect(taskDelete).toEqual([
      expect.objectContaining({
        entityType: "routine",
        entity: expect.objectContaining({
          planned: [expect.objectContaining({ planFingerprint: PLAN_B })],
        }),
      }),
    ]);
  });
});
