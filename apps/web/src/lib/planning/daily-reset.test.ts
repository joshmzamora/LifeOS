import { describe, expect, it } from "vitest";
import type { LifeOSSnapshot, Task } from "@lifeos/core";
import { createEveningReset } from "./daily-reset";

function snapshot(tasks: Task[]): LifeOSSnapshot {
  return {
    events: [],
    tasks,
    routines: [],
    workSessions: [],
    schemaVersion: 2,
  };
}

function task(id: string, patch: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    createdAt: "2026-08-20T12:00:00.000Z",
    updatedAt: "2026-08-20T12:00:00.000Z",
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    ...patch,
  };
}

describe("createEveningReset", () => {
  it("counts only tasks completed on the requested local day", () => {
    const date = new Date(2026, 7, 23, 20, 0, 0);
    const result = createEveningReset(snapshot([
      task("today", { completed: true, completedAt: new Date(2026, 7, 23, 10, 0, 0).toISOString() }),
      task("yesterday", { completed: true, completedAt: new Date(2026, 7, 22, 18, 0, 0).toISOString() }),
      task("legacy", { completed: true }),
      task("open"),
    ]), date);

    expect(result.completedTasks).toBe(1);
    expect(result.openTasks).toBe(1);
  });
});
