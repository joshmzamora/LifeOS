import { EMPTY_SNAPSHOT, type ExecutionRecord, type LifeOSSnapshot, type PlannedBlock, type Task } from "@lifeos/core";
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

function record(
  id: string,
  blockId: string,
  entityId: string,
  status: ExecutionRecord["status"],
  overrides: Partial<ExecutionRecord> = {},
): ExecutionRecord {
  return {
    id,
    entityType: "task",
    entityId,
    plannedBlockId: blockId,
    occurrenceKey: `task:${entityId}`,
    status,
    recordedAt: "2026-08-09T16:00:00.000Z",
    source: "user",
    ...overrides,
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

  it("keeps a started block actionable and ahead of later work", () => {
    const date = new Date(2026, 7, 9);
    const data = snapshot([task("active"), task("later")]);
    const planned = plan([
      block("active-block", "active", new Date(2026, 7, 9, 10), new Date(2026, 7, 9, 11)),
      block("later-block", "later", new Date(2026, 7, 9, 11), new Date(2026, 7, 9, 12)),
    ]);
    const blocks = executionBlocksForDate(
      data,
      planned,
      date,
      [record("start", "active-block", "active", "started", { startedAt: "2026-08-09T15:05:00.000Z" })],
    );

    expect(selectCurrentBlock(blocks, new Date(2026, 7, 9, 10, 30))).toMatchObject({
      block: { id: "active-block" },
      executionState: "started",
    });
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

  it("updates plan-vs-actual progress from append-only execution records", () => {
    const date = new Date(2026, 7, 9);
    const data = snapshot([task("done", { completed: true }), task("partial"), task("skipped"), task("missed")]);
    const planned = plan([
      block("done-block", "done", new Date(2026, 7, 9, 9), new Date(2026, 7, 9, 10)),
      block("partial-block", "partial", new Date(2026, 7, 9, 10), new Date(2026, 7, 9, 11)),
      block("skipped-block", "skipped", new Date(2026, 7, 9, 11), new Date(2026, 7, 9, 12)),
      block("missed-block", "missed", new Date(2026, 7, 9, 12), new Date(2026, 7, 9, 13)),
    ]);
    const records = [
      record("done", "done-block", "done", "completed", { actualMinutes: 45, startedAt: "2026-08-09T14:00:00.000Z", endedAt: "2026-08-09T14:45:00.000Z" }),
      record("partial", "partial-block", "partial", "partial", { actualMinutes: 25, startedAt: "2026-08-09T15:00:00.000Z", endedAt: "2026-08-09T15:25:00.000Z" }),
      record("skipped", "skipped-block", "skipped", "skipped", { endedAt: "2026-08-09T16:00:00.000Z" }),
    ];
    const blocks = executionBlocksForDate(data, planned, date, records);

    expect(progressSummary(data, blocks, new Date(2026, 7, 9, 14))).toMatchObject({
      plannedBlocks: 4,
      completedBlocks: 1,
      partialBlocks: 1,
      skippedBlocks: 1,
      plannedMinutes: 240,
      actualMinutes: 70,
      missedBlocks: 1,
      status: "attention",
    });
    expect(selectNextBlocks(blocks, new Date(2026, 7, 9, 14), date)).toEqual([]);
  });

  it("keeps a historical cancellation terminal and non-actionable", () => {
    const date = new Date(2026, 7, 9);
    const data = snapshot([task("cancelled")]);
    const blocks = executionBlocksForDate(
      data,
      plan([block("cancelled-block", "cancelled", new Date(2026, 7, 9, 10), new Date(2026, 7, 9, 11))]),
      date,
      [record("cancelled", "cancelled-block", "cancelled", "cancelled")],
    );

    expect(blocks[0]?.executionState).toBe("skipped");
    expect(selectCurrentBlock(blocks, new Date(2026, 7, 9, 10, 30))).toBeNull();
    expect(selectNextBlocks(blocks, new Date(2026, 7, 9, 9), date)).toEqual([]);
    expect(progressSummary(data, blocks, new Date(2026, 7, 9, 10, 30))).toMatchObject({
      skippedBlocks: 1,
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
