import type { LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { createManualCommand } from "@/lib/commands/life-change-client";
import { createOfflineMutationRecord, projectOfflineMutation } from "./offline-mutation-queue";
import { projectSnapshotAfterOfflineRollback } from "./offline-mutation-rollback";

function snapshot(): LifeOSSnapshot {
  const task: Task = {
    id: "task-1",
    title: "Physics",
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: "2026-08-10T12:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
  };
  const routine: Routine = {
    id: "routine-1",
    title: "Morning reset",
    preferredWindow: { start: "07:00", end: "08:00" },
    daysOfWeek: [1, 2, 3, 4, 5],
    estimatedMinutes: 30,
    schedulingType: "fixed",
    active: true,
    createdAt: "2026-08-10T12:00:00.000Z",
    updatedAt: "2026-08-10T12:00:00.000Z",
  };
  return { schemaVersion: 2, events: [], tasks: [task], routines: [routine], workSessions: [] };
}

describe("offline rollback projection", () => {
  it("does not resurrect an older rejected optimistic mutation", () => {
    const base = snapshot();
    const failedCommand = createManualCommand(
      { kind: "set_task_status", taskId: "task-1", status: "completed" },
      "Complete this task.",
      { id: "command-a", receivedAt: "2026-08-10T18:00:00.000Z" },
    );
    const failed = {
      ...createOfflineMutationRecord("workspace_12345678", failedCommand, base),
      status: "failed" as const,
    };
    const afterFailedOptimistic = projectOfflineMutation(base, failedCommand.intent, failedCommand.receivedAt);

    const anchorCommand = createManualCommand(
      { kind: "set_routine_active", routineId: "routine-1", active: false },
      "Pause this routine.",
      { id: "command-b", receivedAt: "2026-08-10T18:01:00.000Z" },
    );
    const anchor = createOfflineMutationRecord(
      "workspace_12345678",
      anchorCommand,
      afterFailedOptimistic,
    );

    const restored = projectSnapshotAfterOfflineRollback(anchor, [failed]);

    expect(restored.tasks[0]).toMatchObject({ completed: false });
    expect(restored.tasks[0]).not.toHaveProperty("completedAt");
    expect(restored.routines[0].active).toBe(true);
  });

  it("replays pending mutations queued after the rollback boundary", () => {
    const base = snapshot();
    const anchorCommand = createManualCommand(
      { kind: "set_task_status", taskId: "task-1", status: "completed" },
      "Complete this task.",
      { id: "command-a", receivedAt: "2026-08-10T18:00:00.000Z" },
    );
    const anchor = createOfflineMutationRecord("workspace_12345678", anchorCommand, base);
    const afterAnchor = projectOfflineMutation(base, anchorCommand.intent, anchorCommand.receivedAt);
    const laterCommand = createManualCommand(
      { kind: "set_routine_active", routineId: "routine-1", active: false },
      "Pause this routine.",
      { id: "command-b", receivedAt: "2026-08-10T18:01:00.000Z" },
    );
    const later = createOfflineMutationRecord("workspace_12345678", laterCommand, afterAnchor);

    const restored = projectSnapshotAfterOfflineRollback(anchor, [later]);

    expect(restored.tasks[0].completed).toBe(false);
    expect(restored.routines[0].active).toBe(false);
  });
});
