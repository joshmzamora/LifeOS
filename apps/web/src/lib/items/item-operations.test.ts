import type { Event, LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  editEventEntity,
  editTaskEntity,
  removeEventFromSnapshot,
  removeTaskFromSnapshot,
  setTaskCompletedEntity,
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
    completedAt: CREATED_AT,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    source: { kind: "manual" },
  };
}

function session(taskId = "task-1"): WorkSession {
  return {
    id: `session-${taskId}`,
    taskId,
    plannedStart: "2026-08-10T15:00:00.000Z",
    plannedEnd: "2026-08-10T15:45:00.000Z",
    status: "planned",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    planFingerprint: "fedcba0987654321",
    planningWindow: { start: "2026-08-10T00:00:00.000Z", end: "2026-08-11T00:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 45 },
    schedulerReason: "Scheduled deterministically.",
    provenance: { kind: "scheduler" },
  };
}

function snapshot(): LifeOSSnapshot {
  return {
    schemaVersion: 2,
    events: [event(), { ...event(), id: "event-2" }],
    tasks: [task(), { ...task(), id: "task-2" }],
    routines: [],
    workSessions: [session(), session("task-2")],
  };
}

describe("task and event operations", () => {
  it("edits an event while preserving identity and provenance", () => {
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
    });
  });

  it("edits task intent without encoding calendar placement on the Task", () => {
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
      completed: true,
      completedAt: CREATED_AT,
      estimatedMinutes: 90,
      priority: "high",
      schedulingType: "optional",
    });
    expect(updated).not.toHaveProperty("planned");
  });

  it("tracks task completion separately from WorkSession execution", () => {
    const openTask: Task = { ...task(), completed: false, completedAt: undefined };
    const completed = setTaskCompletedEntity(openTask, true, UPDATED_AT);
    expect(completed).toMatchObject({ completed: true, completedAt: UPDATED_AT });
    expect(completed).not.toHaveProperty("actual");
  });

  it("clears task completion time when reopened", () => {
    const reopened = setTaskCompletedEntity(task(), false, UPDATED_AT);
    expect(reopened.completed).toBe(false);
    expect(reopened.completedAt).toBeUndefined();
  });

  it("removes a deleted event without disturbing tasks or WorkSessions", () => {
    const next = removeEventFromSnapshot(snapshot(), "event-1");
    expect(next.events.map((item) => item.id)).toEqual(["event-2"]);
    expect(next.workSessions).toHaveLength(2);
  });

  it("removes a deleted task and its dependent WorkSessions", () => {
    const next = removeTaskFromSnapshot(snapshot(), "task-1");
    expect(next.tasks.map((item) => item.id)).toEqual(["task-2"]);
    expect(next.workSessions.map((item) => item.taskId)).toEqual(["task-2"]);
  });
});
