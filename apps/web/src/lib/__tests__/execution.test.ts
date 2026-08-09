import { describe, expect, it } from "vitest";
import type { Routine, Task } from "@lifeos/core";
import {
  completeEntityExecution,
  completedOnLocalDate,
  isExecutionActive,
  localDateForInstant,
  startEntityExecution,
} from "../execution";

const task: Task = {
  id: "task-1",
  title: "Write report",
  estimatedMinutes: 45,
  priority: "high",
  schedulingType: "flexible",
  completed: false,
  createdAt: "2026-08-09T14:00:00.000Z",
  updatedAt: "2026-08-09T14:00:00.000Z",
};

const routine: Routine = {
  id: "routine-1",
  title: "Evening review",
  preferredWindow: { start: "19:00", end: "20:00" },
  daysOfWeek: [0],
  estimatedMinutes: 20,
  schedulingType: "flexible",
  active: true,
  createdAt: "2026-08-09T14:00:00.000Z",
  updatedAt: "2026-08-09T14:00:00.000Z",
};

describe("execution state", () => {
  it("starts an executable item without changing its planning metadata", () => {
    const started = startEntityExecution(task, "2026-08-09T15:30:00.000Z");

    expect(started.actual).toEqual({
      startedAt: "2026-08-09T15:30:00.000Z",
      completedAt: undefined,
      actualMinutes: undefined,
    });
    expect(started.priority).toBe("high");
    expect(started.schedulingType).toBe("flexible");
    expect(isExecutionActive(started)).toBe(true);
  });

  it("does not reset the clock when start is retried", () => {
    const started = startEntityExecution(task, "2026-08-09T15:30:00.000Z");
    const retried = startEntityExecution(started, "2026-08-09T15:31:00.000Z");

    expect(retried).toBe(started);
    expect(retried.actual?.startedAt).toBe("2026-08-09T15:30:00.000Z");
  });

  it("completes a task and records actual elapsed minutes", () => {
    const started = startEntityExecution(task, "2026-08-09T15:30:00.000Z");
    const completed = completeEntityExecution(started, "2026-08-09T15:52:01.000Z");

    expect(completed.completed).toBe(true);
    expect(completed.actual?.completedAt).toBe("2026-08-09T15:52:01.000Z");
    expect(completed.actual?.actualMinutes).toBe(23);
    expect(isExecutionActive(completed)).toBe(false);
  });

  it("records routine completion without disabling future occurrences", () => {
    const started = startEntityExecution(routine, "2026-08-10T00:05:00.000Z");
    const completed = completeEntityExecution(started, "2026-08-10T00:20:00.000Z");

    expect(completed.active).toBe(true);
    expect(completed.actual?.actualMinutes).toBe(15);
    expect(completedOnLocalDate(completed, "2026-08-09", "America/Chicago")).toBe(true);
    expect(completedOnLocalDate(completed, "2026-08-10", "America/Chicago")).toBe(false);
  });

  it("resolves local execution dates across UTC boundaries", () => {
    expect(localDateForInstant("2026-08-10T00:30:00.000Z", "America/Chicago")).toBe("2026-08-09");
  });

  it("rejects completion before an item has started", () => {
    expect(() => completeEntityExecution(task, "2026-08-09T15:30:00.000Z")).toThrow(
      "This item has not been started",
    );
  });
});
