import type { Event, LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { getWhatNow } from "./what-now";

const NOW = new Date("2026-08-10T14:30:00.000Z");

function task(): Task {
  return {
    id: "task-1",
    title: "Physics",
    estimatedMinutes: 60,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
  };
}

function session(overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T14:00:00.000Z",
    plannedEnd: "2026-08-10T15:00:00.000Z",
    status: "planned",
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    planFingerprint: "plan",
    planningWindow: { start: "2026-08-10T00:00:00.000Z", end: "2026-08-11T00:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Scheduled.",
    provenance: { kind: "scheduler" },
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Class",
    start: "2026-08-10T14:00:00.000Z",
    end: "2026-08-10T15:00:00.000Z",
    category: "School",
    schedulingType: "fixed",
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  };
}

function snapshot(overrides: Partial<LifeOSSnapshot> = {}): LifeOSSnapshot {
  return {
    events: [],
    tasks: [task()],
    routines: [],
    schemaVersion: 2,
    ...overrides,
    workSessions: overrides.workSessions ?? [],
  };
}

describe("What Now", () => {
  it("prioritizes a current fixed event", () => {
    expect(getWhatNow(snapshot({ events: [event()], workSessions: [session({ status: "in_progress" })] }), NOW)).toMatchObject({
      kind: "current_event",
      title: "Class",
    });
  });

  it("then returns a current in-progress WorkSession", () => {
    expect(getWhatNow(snapshot({ workSessions: [session({ status: "in_progress" })] }), NOW)).toMatchObject({
      kind: "in_progress_session",
      title: "Physics",
    });
  });

  it("returns a current planned WorkSession when it has not been started", () => {
    expect(getWhatNow(snapshot({ workSessions: [session()] }), NOW)).toMatchObject({ kind: "planned_session" });
  });

  it("chooses the chronologically next relevant event or WorkSession deterministically", () => {
    const result = getWhatNow(snapshot({
      events: [event({ start: "2026-08-10T17:00:00.000Z", end: "2026-08-10T18:00:00.000Z" })],
      workSessions: [session({ plannedStart: "2026-08-10T16:00:00.000Z", plannedEnd: "2026-08-10T17:00:00.000Z" })],
    }), NOW);
    expect(result).toMatchObject({ kind: "next_item", itemType: "workSession", title: "Physics" });
  });

  it("returns useful open state when nothing is scheduled", () => {
    expect(getWhatNow(snapshot(), NOW)).toEqual({ kind: "open", message: "Nothing else is scheduled right now." });
  });
});
