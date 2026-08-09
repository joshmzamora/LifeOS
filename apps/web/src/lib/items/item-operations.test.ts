import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { expandEvents } from "../dates/calendar";
import {
  editEventEntity,
  editTaskEntity,
  eventPlanningChanged,
  invalidateCommittedPlannedTimings,
  setTaskCompletedEntity,
  taskPlanningChanged,
} from "./item-operations";

const CREATED_AT = "2026-08-09T18:00:00.000Z";
const UPDATED_AT = "2026-08-09T19:00:00.000Z";
const PLAN_A = "1111111111111111";
const PLAN_B = "2222222222222222";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Write brief",
    estimatedMinutes: 60,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    planned: [
      {
        blockId: "block-task-a",
        start: "2026-08-10T09:00:00.000Z",
        end: "2026-08-10T10:00:00.000Z",
        planFingerprint: PLAN_A,
        appliedAt: CREATED_AT,
      },
    ],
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
      {
        blockId: "block-routine-a",
        start: "2026-08-10T07:00:00.000Z",
        end: "2026-08-10T07:30:00.000Z",
        planFingerprint: PLAN_A,
        appliedAt: CREATED_AT,
      },
      {
        blockId: "block-routine-b",
        start: "2026-08-11T07:00:00.000Z",
        end: "2026-08-11T07:30:00.000Z",
        planFingerprint: PLAN_B,
        appliedAt: CREATED_AT,
      },
    ],
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Weekly class",
    start: "2026-08-10T15:00:00.000Z",
    end: "2026-08-10T16:00:00.000Z",
    category: "Class",
    schedulingType: "fixed",
    recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function taskInput(source: Task, overrides: Partial<Task> = {}) {
  return {
    title: overrides.title ?? source.title,
    due: overrides.due ?? source.due,
    estimatedMinutes: overrides.estimatedMinutes ?? source.estimatedMinutes,
    priority: overrides.priority ?? source.priority,
    schedulingType: overrides.schedulingType ?? source.schedulingType,
    completed: overrides.completed ?? source.completed,
    notes: overrides.notes ?? source.notes,
  };
}

describe("task and event mutation helpers", () => {
  it("invalidates task planned timing for scheduling edits and completion changes but not title-only edits", () => {
    const original = task();
    const titleOnly = editTaskEntity(original, taskInput(original, { title: "Write final brief" }), UPDATED_AT);
    expect(taskPlanningChanged(original, taskInput(original, { title: "Write final brief" }))).toBe(false);
    expect(titleOnly.planned).toEqual(original.planned);

    const estimateEdit = editTaskEntity(original, taskInput(original, { estimatedMinutes: 90 }), UPDATED_AT);
    expect(taskPlanningChanged(original, taskInput(original, { estimatedMinutes: 90 }))).toBe(true);
    expect(estimateEdit.planned).toBeUndefined();
    expect(estimateEdit.estimatedMinutes).toBe(90);

    const completed = setTaskCompletedEntity(original, true, UPDATED_AT);
    expect(completed.completed).toBe(true);
    expect(completed.planned).toBeUndefined();
    expect(completed.actual?.completedAt).toBe(UPDATED_AT);
  });

  it("invalidates all committed blocks from the affected applied plan fingerprint only", () => {
    const snapshot: LifeOSSnapshot = {
      events: [],
      tasks: [task()],
      routines: [routine()],
      schemaVersion: 1,
    };

    const result = invalidateCommittedPlannedTimings(snapshot, UPDATED_AT, new Set([PLAN_A]));
    expect(result.snapshot.tasks[0].planned).toBeUndefined();
    expect(result.snapshot.routines[0].planned).toEqual([
      expect.objectContaining({ planFingerprint: PLAN_B }),
    ]);
    expect(result.tasks).toHaveLength(1);
    expect(result.routines).toHaveLength(1);
  });

  it("detects event planning changes and supports recurring-event edits", () => {
    const original = event();
    expect(eventPlanningChanged(original, { ...original, title: "Renamed class" })).toBe(false);

    const edited = editEventEntity(
      original,
      {
        title: "Tuesday class",
        start: "2026-08-11T15:00:00.000Z",
        end: "2026-08-11T16:30:00.000Z",
        category: "Class",
        schedulingType: "fixed",
        recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [2] },
        notes: undefined,
      },
      UPDATED_AT,
    );

    expect(eventPlanningChanged(original, edited)).toBe(true);
    const occurrences = expandEvents(
      [edited],
      new Date("2026-08-10T00:00:00.000Z"),
      new Date("2026-08-12T23:59:59.999Z"),
    );
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0].eventId).toBe(original.id);
    expect(occurrences[0].start.getUTCDay()).toBe(2);
    expect(occurrences[0].end.getTime() - occurrences[0].start.getTime()).toBe(90 * 60 * 1000);
  });
});
