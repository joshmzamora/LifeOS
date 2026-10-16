import type { LifeOSSnapshot, Task, WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { deadlinePacingDecision, paceTasksForPlanning } from "./deadline-pacing";

const CREATED_AT = "2026-08-10T00:00:00.000Z";
const WINDOW = {
  start: "2026-08-10T00:00:00.000Z",
  end: "2026-08-11T00:00:00.000Z",
};

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Long assignment",
    due: "2026-08-14T23:59:00.000Z",
    estimatedMinutes: 300,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function session(overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T08:00:00.000Z",
    plannedEnd: "2026-08-10T09:00:00.000Z",
    status: "planned",
    planFingerprint: "1234567890abcdef",
    planningWindow: WINDOW,
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "Already planned",
    provenance: { kind: "scheduler" },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function snapshot(tasks: Task[], workSessions: WorkSession[] = []): LifeOSSnapshot {
  return { events: [], tasks, routines: [], workSessions, schemaVersion: 2 };
}

describe("deadline pacing", () => {
  it("exposes an even daily share instead of the full remaining estimate", () => {
    const item = task();
    const decision = deadlinePacingDecision(item, snapshot([item]), WINDOW, "UTC");
    expect(decision).toEqual({
      taskId: "task-1",
      remainingMinutes: 300,
      daysIncludingToday: 5,
      todayMinutes: 60,
    });
    expect(paceTasksForPlanning(snapshot([item]), WINDOW, "UTC")[0].estimatedMinutes).toBe(60);
  });

  it("recalculates from remaining work after a committed session", () => {
    const item = task();
    const state = snapshot([item], [session()]);
    const decision = deadlinePacingDecision(item, state, WINDOW, "UTC");
    expect(decision?.remainingMinutes).toBe(240);
    expect(decision?.todayMinutes).toBe(50);
    expect(paceTasksForPlanning(state, WINDOW, "UTC")[0].estimatedMinutes).toBe(110);
  });

  it("ramps to the full remaining amount when the deadline is today", () => {
    const item = task({ due: "2026-08-10T20:00:00.000Z", estimatedMinutes: 180 });
    expect(deadlinePacingDecision(item, snapshot([item]), WINDOW, "UTC")?.todayMinutes).toBe(180);
  });

  it("keeps a minimum meaningful session for small work far from its deadline", () => {
    const item = task({ estimatedMinutes: 60, due: "2026-08-19T20:00:00.000Z" });
    expect(deadlinePacingDecision(item, snapshot([item]), WINDOW, "UTC")?.todayMinutes).toBe(25);
  });

  it("leaves undated tasks at their full estimate", () => {
    const item = task({ due: undefined, estimatedMinutes: 120 });
    expect(paceTasksForPlanning(snapshot([item]), WINDOW, "UTC")[0].estimatedMinutes).toBe(120);
  });

  it("leaves invalid and overdue deadlines untouched so the scheduler can report them", () => {
    const invalid = task({ id: "invalid", due: "not-a-date", estimatedMinutes: 75 });
    const overdue = task({ id: "overdue", due: "2026-08-09T20:00:00.000Z", estimatedMinutes: 90 });
    const paced = paceTasksForPlanning(snapshot([invalid, overdue]), WINDOW, "UTC");
    expect(paced.map((item) => item.estimatedMinutes)).toEqual([75, 90]);
  });
});
