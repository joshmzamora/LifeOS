import { describe, expect, it } from "vitest";
import type { ExecutionRecord } from "@lifeos/core";
import { mergeBlockExecutionRecords } from "./use-lifeos-execution";

function record(id: string, blockId: string, status: ExecutionRecord["status"], at: string): ExecutionRecord {
  return {
    id,
    entityType: "task",
    entityId: blockId,
    plannedBlockId: blockId,
    status,
    recordedAt: at,
    source: "user",
  };
}

describe("execution history merge", () => {
  it("replaces one block lifecycle without dropping other block history", () => {
    const current = [
      record("a-start", "block-a", "started", "2026-08-09T15:00:00.000Z"),
      record("b-complete", "block-b", "completed", "2026-08-09T16:00:00.000Z"),
    ];
    const replacement = [
      record("a-start", "block-a", "started", "2026-08-09T15:00:00.000Z"),
      record("a-complete", "block-a", "completed", "2026-08-09T15:30:00.000Z"),
    ];

    expect(mergeBlockExecutionRecords(current, "block-a", replacement).map((item) => item.id)).toEqual([
      "a-start",
      "a-complete",
      "b-complete",
    ]);
  });
});
