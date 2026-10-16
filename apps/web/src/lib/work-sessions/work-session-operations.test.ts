import type { WorkSession } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  cancelWorkSessionEntity,
  completeWorkSessionEntity,
  moveWorkSessionEntity,
  skipWorkSessionEntity,
  startWorkSessionEntity,
} from "./work-session-operations";

function session(overrides: Partial<WorkSession> = {}): WorkSession {
  return {
    id: "session-1",
    taskId: "task-1",
    plannedStart: "2026-08-10T14:00:00.000Z",
    plannedEnd: "2026-08-10T15:00:00.000Z",
    status: "planned",
    createdAt: "2026-08-09T00:00:00.000Z",
    updatedAt: "2026-08-09T00:00:00.000Z",
    planFingerprint: "plan-1",
    planningWindow: { start: "2026-08-10T00:00:00.000Z", end: "2026-08-11T00:00:00.000Z" },
    chunk: { index: 0, count: 1, plannedMinutes: 60 },
    schedulerReason: "First fit.",
    provenance: { kind: "scheduler" },
    ...overrides,
  };
}

describe("WorkSession operations", () => {
  it("starts a planned session without changing its planned timing", () => {
    const started = startWorkSessionEntity(session(), "2026-08-10T14:05:00.000Z");
    expect(started).toMatchObject({
      status: "in_progress",
      plannedStart: "2026-08-10T14:00:00.000Z",
      plannedEnd: "2026-08-10T15:00:00.000Z",
      actual: { startedAt: "2026-08-10T14:05:00.000Z" },
    });
  });

  it("completes with plan-versus-actual timing preserved", () => {
    const started = startWorkSessionEntity(session(), "2026-08-10T14:05:00.000Z");
    const completed = completeWorkSessionEntity(started, "2026-08-10T14:45:00.000Z");
    expect(completed).toMatchObject({
      status: "completed",
      plannedStart: "2026-08-10T14:00:00.000Z",
      plannedEnd: "2026-08-10T15:00:00.000Z",
      actual: {
        startedAt: "2026-08-10T14:05:00.000Z",
        completedAt: "2026-08-10T14:45:00.000Z",
        actualMinutes: 40,
      },
    });
  });

  it("skips a planned session while preserving it as history", () => {
    expect(skipWorkSessionEntity(session(), "2026-08-10T13:00:00.000Z", "Too tired")).toMatchObject({
      id: "session-1",
      status: "skipped",
      statusReason: "Too tired",
    });
  });

  it("refuses to move, start, or skip completed history", () => {
    const completed = session({ status: "completed" });
    expect(() => startWorkSessionEntity(completed, "2026-08-10T16:00:00.000Z")).toThrow(/cannot be started/);
    expect(() => skipWorkSessionEntity(completed, "2026-08-10T16:00:00.000Z")).toThrow(/cannot be skipped/);
    expect(() => moveWorkSessionEntity(completed, {
      start: "2026-08-11T14:00:00.000Z",
      end: "2026-08-11T15:00:00.000Z",
      planFingerprint: "plan-2",
      planningWindow: completed.planningWindow,
      schedulerReason: "Deferred.",
      provenance: { kind: "defer" },
    }, "2026-08-10T16:00:00.000Z")).toThrow(/cannot be moved/);
  });

  it("uses cancelled, not skipped, for automatic stale-plan retirement", () => {
    const cancelled = cancelWorkSessionEntity(session(), "2026-08-10T13:00:00.000Z", "Task completed.");
    expect(cancelled).toMatchObject({ status: "cancelled", statusReason: "Task completed." });
  });
});
