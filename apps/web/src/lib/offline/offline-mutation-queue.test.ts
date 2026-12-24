import type { Event, LifeOSSnapshot, Routine, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { createManualCommand, LifeChangeRequestError } from "@/lib/commands/life-change-client";
import { choreDoneIntent } from "@/lib/todos/finish-chore";
import {
  createOfflineMutationRecord,
  isTransientOfflineMutationError,
  offlineCommandIdFromChangeSet,
  optimisticOfflineApplyResponse,
  projectOfflineMutation,
  projectPendingOfflineMutations,
} from "./offline-mutation-queue";

const AT = "2026-08-10T18:00:00.000Z";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Physics",
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-10T12:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Class",
    start: "2026-08-10T19:00:00.000Z",
    end: "2026-08-10T20:00:00.000Z",
    category: "Class",
    schedulingType: "fixed",
    createdAt: "2026-08-10T12:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
    ...overrides,
  };
}

function routine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "routine-1",
    title: "Morning reset",
    preferredWindow: { start: "07:00", end: "08:00" },
    daysOfWeek: [1, 2, 3, 4, 5],
    estimatedMinutes: 30,
    schedulingType: "fixed",
    active: true,
    createdAt: "2026-08-10T12:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
    ...overrides,
  };
}

function workSession(overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T18:00:00.000Z",
    plannedEnd: "2026-08-10T19:00:00.000Z",
    status: "planned",
    planFingerprint: "plan-1",
    planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "test",
    provenance: { kind: "scheduler" },
    createdAt: "2026-08-10T12:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
    ...overrides,
  };
}

function snapshot(): LifeOSSnapshot {
  return {
    schemaVersion: 2,
    events: [event()],
    tasks: [task()],
    routines: [routine()],
    workSessions: [workSession()],
  };
}

describe("offline mutation projection", () => {
  it("projects deterministic one-tap entity changes immediately", () => {
    const completed = projectOfflineMutation(
      snapshot(),
      { kind: "set_task_status", taskId: "task-1", status: "completed" },
      AT,
    );
    expect(completed.tasks[0]).toMatchObject({ completed: true, completedAt: AT, updatedAt: AT });

    const paused = projectOfflineMutation(
      completed,
      { kind: "set_routine_active", routineId: "routine-1", active: false },
      AT,
    );
    expect(paused.routines[0]).toMatchObject({ active: false, updatedAt: AT });

    const started = projectOfflineMutation(
      paused,
      { kind: "start_work_session", workSessionId: "session-1" },
      AT,
    );
    expect(started.workSessions[0]).toMatchObject({ status: "in_progress", actual: { startedAt: AT } });
  });

  it("preserves the click timestamp for an offline completion", () => {
    const startedAt = "2026-08-10T17:30:00.000Z";
    const current = snapshot();
    current.workSessions = [workSession({ status: "in_progress", actual: { startedAt } })];
    const completed = projectOfflineMutation(
      current,
      { kind: "complete_work_session", workSessionId: "session-1" },
      AT,
    );
    expect(completed.workSessions[0]).toMatchObject({
      status: "completed",
      actual: { startedAt, completedAt: AT, actualMinutes: 30 },
    });
  });

  it("removes dependent work sessions when a task is deleted", () => {
    const projected = projectOfflineMutation(
      snapshot(),
      { kind: "delete_entity", entityType: "task", entityId: "task-1" },
      AT,
    );
    expect(projected.tasks).toEqual([]);
    expect(projected.workSessions).toEqual([]);
  });

  it("replays only pending records in deterministic enqueue order", () => {
    const current = snapshot();
    const complete = createOfflineMutationRecord(
      "workspace_12345678",
      createManualCommand(
        { kind: "set_task_status", taskId: "task-1", status: "completed" },
        "Complete this task.",
        { id: "command-a", receivedAt: "2026-08-10T18:00:00.000Z" },
      ),
      current,
    );
    const reopen = createOfflineMutationRecord(
      "workspace_12345678",
      createManualCommand(
        { kind: "set_task_status", taskId: "task-1", status: "open" },
        "Reopen this task.",
        { id: "command-b", receivedAt: "2026-08-10T18:01:00.000Z" },
      ),
      current,
    );
    const synced = { ...complete, id: "command-c", status: "synced" as const };
    const result = projectPendingOfflineMutations(current, [reopen, synced, complete]);
    expect(result.tasks[0].completed).toBe(false);
    expect(result.tasks[0].completedAt).toBeUndefined();
  });
});

describe("offline mutation reliability", () => {
  it("uses a stable local change-set id and honest offline summary", () => {
    const current = snapshot();
    const record = createOfflineMutationRecord(
      "workspace_12345678",
      createManualCommand(
        { kind: "set_routine_active", routineId: "routine-1", active: false },
        "Pause this routine.",
        { id: "command-1", receivedAt: AT },
      ),
      current,
    );
    const response = optimisticOfflineApplyResponse(record);
    expect(response.changeSetId).toBe("offline:command-1");
    expect(offlineCommandIdFromChangeSet(response.changeSetId)).toBe("command-1");
    expect(response.summary).toContain("Saved offline and waiting to sync");
  });

  it("shows a repeating chore checked offline as done, with one next round, until it is taken back", () => {
    const chore = task({ due: "2026-08-11T01:00:00.000Z", notes: "LifeOS list: chores\nLifeOS chore frequency: weekly" });
    const current = { ...snapshot(), tasks: [chore] };
    const finish = choreDoneIntent(chore, true, new Date(AT));
    const done = projectOfflineMutation(current, finish, AT);
    expect(done.tasks.map((item) => [item.title, item.completed])).toEqual([["Physics", true], ["Physics", false]]);
    // Another device finished it first.
    expect(projectOfflineMutation(done, finish, "2026-08-10T19:00:00.000Z")).toEqual(done);
    expect(projectOfflineMutation(done, choreDoneIntent(done.tasks[0], false), "2026-08-10T19:00:00.000Z").tasks).toMatchObject([{ id: chore.id, completed: false }]);
  });

  it("retries network/temporary failures but not rejected mutations", () => {
    expect(isTransientOfflineMutationError(new TypeError("Failed to fetch"))).toBe(true);
    for (const status of [408, 425, 429, 500, 502, 503, 504, 520, 522, 524]) {
      expect(isTransientOfflineMutationError(new LifeChangeRequestError("Temporary", "temporary", status))).toBe(true);
    }
    for (const status of [400, 409, 422, 501, 505]) {
      expect(isTransientOfflineMutationError(new LifeChangeRequestError("Rejected", "invalid", status))).toBe(false);
    }
    expect(isTransientOfflineMutationError(new Error("Invalid local state"))).toBe(false);
  });
});
