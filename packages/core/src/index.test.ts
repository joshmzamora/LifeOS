import { describe, expect, it } from "vitest";
import {
  completedWorkSessionMinutes,
  normalizeLifeOSSnapshot,
  taskEffortSummary,
  type Task,
  type WorkSession,
} from "./index";

const CREATED_AT = "2026-08-23T00:00:00.000Z";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task",
    title: "Task",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    estimatedMinutes: 60,
    ...overrides,
  };
}

function completedSession(actualMinutes?: number): WorkSession {
  return {
    id: "session",
    taskId: "task",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    plannedStart: "2026-08-23T15:00:00.000Z",
    plannedEnd: "2026-08-23T16:00:00.000Z",
    status: "completed",
    actual: actualMinutes === undefined
      ? { completedAt: CREATED_AT }
      : { actualMinutes, completedAt: CREATED_AT },
    planFingerprint: "plan",
    planningWindow: {
      start: "2026-08-23T15:00:00.000Z",
      end: "2026-08-23T16:00:00.000Z",
    },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Test session",
    provenance: { kind: "scheduler" },
  };
}

describe("snapshot normalization", () => {
  it("fills every missing entity collection instead of leaving partial snapshots unsafe", () => {
    expect(normalizeLifeOSSnapshot({ schemaVersion: 1 })).toEqual({
      events: [],
      tasks: [],
      routines: [],
      workSessions: [],
      schemaVersion: 2,
    });
  });

  it("rejects malformed collection values from persisted or remote JSON", () => {
    const malformed = {
      events: null,
      tasks: "not-an-array",
      routines: {},
      workSessions: 1,
      schemaVersion: 1,
    } as unknown as Parameters<typeof normalizeLifeOSSnapshot>[0];

    expect(normalizeLifeOSSnapshot(malformed)).toEqual({
      events: [],
      tasks: [],
      routines: [],
      workSessions: [],
      schemaVersion: 2,
    });
  });
});

describe("completed work-session effort", () => {
  it("respects an explicitly recorded zero-minute actual instead of falling back to planned duration", () => {
    const session = completedSession(0);

    expect(completedWorkSessionMinutes(session)).toBe(0);
    expect(taskEffortSummary(task(), [session])).toMatchObject({
      completedMinutes: 0,
      remainingUnscheduledMinutes: 60,
    });
  });

  it("still falls back to planned duration when actual minutes were not recorded", () => {
    expect(completedWorkSessionMinutes(completedSession())).toBe(60);
  });
});

describe("task effort estimates", () => {
  it("treats a non-finite persisted estimate as unset instead of returning NaN", () => {
    const invalidTask = task({ estimatedMinutes: Number.NaN });

    expect(taskEffortSummary(invalidTask, [])).toEqual({
      estimatedMinutes: 0,
      completedMinutes: 0,
      committedMinutes: 0,
      remainingUnscheduledMinutes: 0,
    });
  });

  it("still clamps a finite negative estimate to zero", () => {
    expect(taskEffortSummary(task({ estimatedMinutes: -30 }), []).estimatedMinutes).toBe(0);
  });
});
