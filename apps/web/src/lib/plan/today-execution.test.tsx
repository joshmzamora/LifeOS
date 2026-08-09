import { EMPTY_SNAPSHOT, type LifeOSSnapshot, type PlannedBlock, type Task } from "@lifeos/core";
import type { UnscheduledItem } from "@lifeos/scheduler";
import { describe, expect, it } from "vitest";
import {
  attentionItems,
  executionBlocksForDate,
  progressSummary,
  selectCurrentBlock,
  selectNextBlocks,
  type PersistedPlanView,
} from "./today-execution";

function task(id: string, overrides: Partial<Task> = {}): Task {
  const at = new Date(2026, 7, 9, 8).toISOString();
  return {
    id,
    title: id,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    estimatedMinutes: 60,
    createdAt: at,
    updatedAt: at,
    ...overrides,
  };
}

function block(id: string, entityId: string, start: Date, end: Date): PlannedBlock {
  return {
    id,
    planId: "plan:today",
    entityType: "task",
    entityId,
    start: start.toISOString(),
    end: end.toISOString(),
    reason: "Deterministic placement.",
    state: "planned",
  };
}

function plan(blocks: PlannedBlock[], unscheduled: UnscheduledItem[] = []): PersistedPlanView {
  return {
    plan: {
      id: "plan:today",
      windowStart: new Date(2026, 7, 9, 7).toISOString(),
      windowEnd: new Date(2026, 7, 10, 7).toISOString(),
      generatedAt: new Date(2026, 7, 9, 8).toISOString(),
      schedulerVersion: "lifeos-v3",
      inputFingerprint: "abc",
      status: "active",
    },
    blocks,
    unscheduled,
  };
}

function snapshot(tasks: Task[]): LifeOSSnapshot {
  return { ...EMPTY_SNAPSHOT, tasks };
}

describe("Today execution model", () => {
  it("selects the active incomplete block", () => {
    const date = new Date(2026, 7, 9);
    const first = task("first", { completed: true });
    const active = task("active");
    const data = snapshot([first, active]);
    const blocks = executionBlocksForDate(
      data,
      plan([
        block("a", first.id, new Date(2026, 7, 9, 9), new Date(2026, 7, 9, 10)),
        block("b", active.id, new Date(2026, 7, 9, 10), new Date(2026, 7, 9, 11)),
      ]),
      date,
    );

    expect(selectCurrentBlock(blocks, new Date(2026, 7, 9, 10, 30))?.block.id).toBe("b");
  });

  it("orders upcoming incomplete blocks by start time then stable id", () => {
    const date = new Date(2026, 7, 9);
    const data = snapshot([task("a"), task("b"), task("c")]);
    const blocks = executionBlocksForDate(
      data,
      plan([
        block("c", "c", new Date(2026, 7, 9, 13), new Date(2026, 7, 9, 14)),
        block("b", "b", new Date(2026, 7, 9, 11), new Date(2026, 7, 9, 12)),
        block("a", "a", new Date(2026, 7, 9, 11), new Date(2026, 7, 9, 12)),
      ]),
      date,
    );

    expect(selectNextBlocks(blocks, new Date(2026, 7, 9, 10), date).map((item) => item.block.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("surfaces deterministic scheduler reasons and overdue fallback reasons", () => {
    const due = new Date(2026, 7, 9, 8).toISOString();
    const data = snapshot([task("unscheduled"), task("overdue", { due })]);
    const items = attentionItems(
      data,
      plan([], [
        {
          entityType: "task",
          entityId: "unscheduled",
          code: "missing_duration",
          message: "No duration is available for this task.",
        },
      ]),
      new Date(2026, 7, 9, 12),
    );

    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ entityId: "unscheduled", reason: "No duration is available for this task." }),
        expect.objectContaining({ entityId: "overdue", reason: "Overdue and not scheduled in the active plan." }),
      ]),
    );
  });

  it("derives a deterministic unscheduled reason from persisted plan data", () => {
    const data = snapshot([task("missing-duration", { estimatedMinutes: undefined })]);
    const items = attentionItems(data, plan([]), new Date(2026, 7, 9, 12));

    expect(items).toEqual([
      expect.objectContaining({
        entityId: "missing-duration",
        reason: "Not scheduled: no duration estimate is available.",
        overdue: false,
      }),
    ]);
  });

  it("calculates plan-vs-actual progress and detects missed work", () => {
    const date = new Date(2026, 7, 9);
    const data = snapshot([
      task("done", { completed: true, actual: { completedAt: new Date(2026, 7, 9, 10).toISOString(), actualMinutes: 45 } }),
      task("missed"),
    ]);
    const blocks = executionBlocksForDate(
      data,
      plan([
        block("done-block", "done", new Date(2026, 7, 9, 9), new Date(2026, 7, 9, 10)),
        block("missed-block", "missed", new Date(2026, 7, 9, 10), new Date(2026, 7, 9, 11)),
      ]),
      date,
    );

    expect(progressSummary(data, blocks, new Date(2026, 7, 9, 12))).toMatchObject({
      plannedBlocks: 2,
      completedBlocks: 1,
      plannedMinutes: 120,
      actualMinutes: 45,
      missedBlocks: 1,
      status: "attention",
    });
  });

  it("derives an explicit empty-plan state", () => {
    const data = snapshot([task("open")]);
    const date = new Date(2026, 7, 9);
    const blocks = executionBlocksForDate(data, null, date);

    expect(blocks).toEqual([]);
    expect(selectCurrentBlock(blocks, new Date(2026, 7, 9, 10))).toBeNull();
    expect(selectNextBlocks(blocks, new Date(2026, 7, 9, 10), date)).toEqual([]);
    expect(progressSummary(data, blocks, new Date(2026, 7, 9, 10))).toMatchObject({
      plannedBlocks: 0,
      completedBlocks: 0,
      status: "empty",
    });
  });
});
