import { describe, expect, it, vi } from "vitest";
import type { ExecutionRecord } from "@lifeos/core";
import { fetchExecutionRecords, requestExecutionAction } from "./execution-client";

const started: ExecutionRecord = {
  id: "execution-start",
  entityType: "task",
  entityId: "task-a",
  plannedBlockId: "block-a",
  occurrenceKey: "task:task-a",
  startedAt: "2026-08-09T15:00:00.000Z",
  status: "started",
  recordedAt: "2026-08-09T15:00:00.000Z",
  source: "user",
};

describe("execution client", () => {
  it("loads authenticated active-plan execution records", async () => {
    const fetchImpl: typeof fetch = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return Response.json({ records: [started] });
    });
    await expect(fetchExecutionRecords(fetchImpl)).resolves.toEqual([started]);
  });

  it("posts a partial action with the requested duration", async () => {
    const fetchImpl: typeof fetch = vi.fn(async (...args: Parameters<typeof fetch>) => {
      const [, init] = args;
      expect(JSON.parse(String(init?.body))).toEqual({ plannedBlockId: "block-a", action: "partial", actualMinutes: 20 });
      return Response.json({
        record: { ...started, id: "partial", status: "partial", actualMinutes: 20 },
        records: [started, { ...started, id: "partial", status: "partial", actualMinutes: 20 }],
        idempotent: false,
      });
    });

    const result = await requestExecutionAction("block-a", "partial", 20, fetchImpl);
    expect(result.record).toMatchObject({ status: "partial", actualMinutes: 20 });
  });

  it("surfaces lifecycle validation failures", async () => {
    const fetchImpl: typeof fetch = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return Response.json({ error: "Start the block before completing it", code: "block_not_started" }, { status: 409 });
    });
    await expect(requestExecutionAction("block-a", "complete", undefined, fetchImpl)).rejects.toThrow(
      "Start the block before completing it",
    );
  });
});
