import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { prepareEntityDelete, prepareEntitySave } from "./entity-mutation-invalidation";

const CREATED_AT = "2026-08-09T18:00:00.000Z";
const UPDATED_AT = "2026-08-09T19:00:00.000Z";

function planned(blockId: string, start: string) {
  return {
    blockId,
    start,
    end: new Date(Date.parse(start) + 30 * 60 * 1000).toISOString(),
    planFingerprint: "aaaaaaaaaaaaaaaa",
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
    planned: [planned("task-a", "2026-08-10T09:00:00.000Z")],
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
    planned: [planned("routine-a", "2026-08-10T07:00:00.000Z")],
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
  it("clears the edited task and every committed sibling block after a scheduling edit", () => {
    const prepared = prepareEntitySave(
      snapshot(),
      "task",
      task({ estimatedMinutes: 90, updatedAt: UPDATED_AT }),
      UPDATED_AT,
    );

    expect((prepared.entity as Task).planned).toBeUndefined();
    expect(prepared.invalidated).toEqual([
      expect.objectContaining({
        entityType: "routine",
        entity: expect.objectContaining({ id: "routine-1", planned: undefined }),
      }),
    ]);
  });

  it("preserves plans for event metadata edits and clears them for scheduling edits", () => {
    const renamed = prepareEntitySave(
      snapshot(),
      "event",
      event({ title: "Renamed class", updatedAt: UPDATED_AT }),
      UPDATED_AT,
    );
    expect(renamed.invalidated).toEqual([]);

    const moved = prepareEntitySave(
      snapshot(),
      "event",
      event({
        start: "2026-08-10T09:00:00.000Z",
        end: "2026-08-10T10:00:00.000Z",
        updatedAt: UPDATED_AT,
      }),
      UPDATED_AT,
    );
    expect(moved.invalidated).toHaveLength(2);
    expect(moved.invalidated.every((update) => update.entity.planned === undefined)).toBe(true);
  });

  it("invalidates all remaining committed timing on task or event deletion", () => {
    const eventDelete = prepareEntityDelete(snapshot(), "event", "event-1", UPDATED_AT);
    expect(eventDelete).toHaveLength(2);

    const taskDelete = prepareEntityDelete(snapshot(), "task", "task-1", UPDATED_AT);
    expect(taskDelete).toEqual([
      expect.objectContaining({
        entityType: "routine",
        entity: expect.objectContaining({ planned: undefined }),
      }),
    ]);
  });

  it("does not invalidate plans for metadata-only task edits or missing deletes", () => {
    const renamed = prepareEntitySave(
      snapshot(),
      "task",
      task({ title: "Renamed work", updatedAt: UPDATED_AT }),
      UPDATED_AT,
    );
    expect((renamed.entity as Task).planned).toHaveLength(1);
    expect(renamed.invalidated).toEqual([]);
    expect(prepareEntityDelete(snapshot(), "event", "missing", UPDATED_AT)).toEqual([]);
  });

  it("completes only the current task while preserving the rest of the committed day", () => {
    const completed = prepareEntitySave(
      snapshot(),
      "task",
      task({ completed: true, updatedAt: UPDATED_AT }),
      UPDATED_AT,
    );

    expect((completed.entity as Task).planned).toBeUndefined();
    expect(completed.invalidated).toEqual([]);
  });

  it("invalidates the committed day when a completed task is reopened", () => {
    const current = snapshot();
    current.tasks = [task({ completed: true })];
    const reopened = prepareEntitySave(
      current,
      "task",
      task({ completed: false, updatedAt: UPDATED_AT }),
      UPDATED_AT,
    );

    expect((reopened.entity as Task).planned).toBeUndefined();
    expect(reopened.invalidated).toEqual([
      expect.objectContaining({ entityType: "routine", entity: expect.objectContaining({ planned: undefined }) }),
    ]);
  });
});
