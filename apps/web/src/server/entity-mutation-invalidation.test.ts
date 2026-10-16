import type { Event, LifeOSSnapshot, Routine, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { prepareEntitySave } from "./entity-mutation-invalidation";

const NOW = "2026-08-10T12:00:00.000Z";

function task(id = "task-1", overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Meeting",
    start: "2026-08-10T14:00:00.000Z",
    end: "2026-08-10T15:00:00.000Z",
    category: "Work",
    schedulingType: "fixed",
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function session(
  id: string,
  taskId: string,
  status: WorkSession["status"] = "planned",
  overrides: Partial<WorkSession> = {},
): WorkSession {
  return {
    id,
    taskId,
    plannedStart: "2026-08-10T13:00:00.000Z",
    plannedEnd: "2026-08-10T14:00:00.000Z",
    status,
    createdAt: NOW,
    updatedAt: NOW,
    planFingerprint: "plan",
    planningWindow: { start: "2026-08-10T00:00:00.000Z", end: "2026-08-11T00:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Scheduled.",
    provenance: { kind: "scheduler" },
    ...overrides,
  };
}

function routine(): Routine {
  return {
    id: "routine-1",
    title: "Reset",
    preferredWindow: { start: "18:00", end: "19:00" },
    daysOfWeek: [1],
    estimatedMinutes: 30,
    schedulingType: "flexible",
    active: true,
    createdAt: NOW,
    updatedAt: NOW,
    planned: [{ blockId: "routine-block", start: "2026-08-10T18:00:00.000Z", end: "2026-08-10T18:30:00.000Z", planFingerprint: "plan", appliedAt: NOW }],
  };
}

function snapshot(): LifeOSSnapshot {
  return {
    schemaVersion: 2,
    events: [event()],
    tasks: [task("task-1"), task("task-2")],
    routines: [routine()],
    workSessions: [
      session("planned-1", "task-1"),
      session("planned-2", "task-2"),
      session("completed", "task-1", "completed"),
      session("active", "task-1", "in_progress"),
    ],
  };
}

describe("entity mutation invalidation", () => {
  it("cancels only planned sessions for a Task whose scheduling constraints changed", () => {
    const state = snapshot();
    const changed = { ...state.tasks[0], estimatedMinutes: 90, updatedAt: NOW };
    const prepared = prepareEntitySave(state, "task", changed, NOW);
    expect(prepared.invalidated.map((item) => item.entity.id)).toEqual(["planned-1"]);
    expect((prepared.invalidated[0].entity as WorkSession).status).toBe("cancelled");
  });

  it("does not cancel sessions for a title-only Task edit", () => {
    const state = snapshot();
    const changed = { ...state.tasks[0], title: "Renamed" };
    expect(prepareEntitySave(state, "task", changed, NOW).invalidated).toEqual([]);
  });

  it("invalidates only WorkSessions and routine blocks that conflict with a changed fixed event", () => {
    const state = snapshot();
    state.workSessions.push(session("unrelated", "task-2", "planned", {
      plannedStart: "2026-08-11T16:00:00.000Z",
      plannedEnd: "2026-08-11T17:00:00.000Z",
    }));
    const changed = { ...state.events[0], start: "2026-08-10T13:00:00.000Z", end: "2026-08-10T14:00:00.000Z" };
    const invalidated = prepareEntitySave(state, "event", changed, NOW).invalidated;
    expect(invalidated.map((item) => `${item.entityType}:${item.entity.id}`).sort()).toEqual([
      "workSession:planned-1",
      "workSession:planned-2",
    ]);
    expect(invalidated.some((item) => item.entity.id === "unrelated")).toBe(false);
  });

  it("removes only the conflicting occurrence from a routine plan", () => {
    const state = snapshot();
    state.routines[0].planned = [
      ...(state.routines[0].planned ?? []),
      { blockId: "routine-next", start: "2026-08-17T18:00:00.000Z", end: "2026-08-17T18:30:00.000Z", planFingerprint: "plan", appliedAt: NOW },
    ];
    const changed = { ...state.events[0], start: "2026-08-10T18:00:00.000Z", end: "2026-08-10T18:15:00.000Z" };
    const invalidated = prepareEntitySave(state, "event", changed, NOW).invalidated;
    const updated = invalidated.find((item) => item.entityType === "routine")?.entity as Routine;
    expect(updated.planned?.map((timing) => timing.blockId)).toEqual(["routine-next"]);
  });

  it("targets conflicts from a recurring event without disturbing other days", () => {
    const state = snapshot();
    state.workSessions = [
      session("monday", "task-1", "planned", { plannedStart: "2026-08-17T13:30:00.000Z", plannedEnd: "2026-08-17T14:30:00.000Z" }),
      session("tuesday", "task-2", "planned", { plannedStart: "2026-08-18T13:30:00.000Z", plannedEnd: "2026-08-18T14:30:00.000Z" }),
    ];
    const changed = event({
      start: "2026-08-10T14:00:00.000Z",
      end: "2026-08-10T15:00:00.000Z",
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
    });
    expect(prepareEntitySave(state, "event", changed, NOW).invalidated.map((item) => item.entity.id)).toEqual(["monday"]);
  });

  it("does not invalidate execution state for a metadata-only Event edit", () => {
    const state = snapshot();
    expect(prepareEntitySave(state, "event", { ...state.events[0], title: "Renamed" }, NOW).invalidated).toEqual([]);
  });

});
