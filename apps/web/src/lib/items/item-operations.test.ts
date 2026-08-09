import type { Event, LifeOSSnapshot, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  editEventEntity,
  editTaskEntity,
  removeEventFromSnapshot,
  removeTaskFromSnapshot,
  setTaskCompletedEntity,
  startTaskEntity,
} from "./item-operations";

const CREATED_AT = "2026-08-01T12:00:00.000Z";
const UPDATED_AT = "2026-08-09T20:10:00.000Z";

function event(): Event {
  return {
    id: "event-1",
    title: "Original event",
    start: "2026-08-10T14:00:00.000Z",
    end: "2026-08-10T15:00:00.000Z",
    category: "Work",
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    source: { kind: "import", provider: "calendar" },
    auditTrail: [{ id: "audit-1", at: CREATED_AT, actor: "import", action: "save" }],
    planned: [{
      blockId: "block-event",
      start: "2026-08-10T14:00:00.000Z",
      end: "2026-08-10T15:00:00.000Z",
      planFingerprint: "1234567890abcdef",
      appliedAt: CREATED_AT,
    }],
  };
}

function task(): Task {
  return {
    id: "task-1",
    title: "Original task",
    due: "2026-08-10T17:00:00.000Z",
    estimatedMinutes: 45,
    priority: "normal",
    schedulingType: "flexible",
    completed: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    source: { kind: "manual" },
    actual: { completedAt: CREATED_AT, actualMinutes: 40 },
    planned: [{
      blockId: "block-task",
      start: "2026-08-10T15:00:00.000Z",
      end: "2026-08-10T15:45:00.000Z",
      planFingerprint: "fedcba0987654321",
      appliedAt: CREATED_AT,
    }],
  };
}

function snapshot(): LifeOSSnapshot {
  return {
    schemaVersion: 1,
    events: [event(), { ...event(), id: "event-2" }],
    tasks: [task(), { ...task(), id: "task-2" }],
    routines: [],
  };
}

describe("task and event operations", () => {
  it("edits an event while preserving identity and existing planning metadata", () => {
    const existing = event();
    const updated = editEventEntity(existing, {
      title: "  Renamed event  ",
      start: "2026-08-10T16:00:00.000Z",
      end: "2026-08-10T17:30:00.000Z",
      category: "Personal",
      schedulingType: "flexible",
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
      notes: "  Bring notes  ",
    }, UPDATED_AT);

    expect(updated).toMatchObject({
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: UPDATED_AT,
      title: "Renamed event",
      start: "2026-08-10T16:00:00.000Z",
      end: "2026-08-10T17:30:00.000Z",
      category: "Personal",
      schedulingType: "flexible",
      notes: "Bring notes",
      source: existing.source,
      auditTrail: existing.auditTrail,
      planned: existing.planned,
    });
  });

  it("edits a task without resetting completion, actual timing, or committed plan metadata", () => {
    const existing = task();
    const updated = editTaskEntity(existing, {
      title: "  Revised task  ",
      due: undefined,
      estimatedMinutes: 90,
      priority: "high",
      schedulingType: "optional",
      notes: undefined,
    }, UPDATED_AT);

    expect(updated).toMatchObject({
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: UPDATED_AT,
      title: "Revised task",
      estimatedMinutes: 90,
      priority: "high",
      schedulingType: "optional",
      completed: true,
      source: existing.source,
      actual: existing.actual,
      planned: existing.planned,
    });
    expect(updated.due).toBe(undefined);
  });

  it("records task start and completion timing without changing scheduling fields", () => {
    const openTask: Task = { ...task(), completed: false, actual: undefined };
    const started = startTaskEntity(openTask, "2026-08-09T20:00:00.000Z");
    const completed = setTaskCompletedEntity(started, true, "2026-08-09T20:42:00.000Z");

    expect(started.actual).toEqual({ startedAt: "2026-08-09T20:00:00.000Z" });
    expect(completed).toMatchObject({
      completed: true,
      estimatedMinutes: openTask.estimatedMinutes,
      planned: openTask.planned,
      actual: {
        startedAt: "2026-08-09T20:00:00.000Z",
        completedAt: "2026-08-09T20:42:00.000Z",
        actualMinutes: 42,
      },
    });
  });

  it("resets actual timing when a completed task is reopened", () => {
    const reopened = setTaskCompletedEntity(task(), false, UPDATED_AT);
    expect(reopened.completed).toBe(false);
    expect(reopened.actual).toBeUndefined();
  });

  it("removes a deleted event from snapshots without disturbing other entity types", () => {
    const next = removeEventFromSnapshot(snapshot(), "event-1");
    expect(next.events.map((item) => item.id)).toEqual(["event-2"]);
    expect(next.tasks.map((item) => item.id)).toEqual(["task-1", "task-2"]);
  });

  it("removes a deleted task and its committed planning metadata from snapshots", () => {
    const next = removeTaskFromSnapshot(snapshot(), "task-1");
    expect(next.tasks.map((item) => item.id)).toEqual(["task-2"]);
    expect(next.events.map((item) => item.id)).toEqual(["event-1", "event-2"]);
  });
});
