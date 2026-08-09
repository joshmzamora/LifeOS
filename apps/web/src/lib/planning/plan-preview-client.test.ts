import type { LifeOSSnapshot } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { describe, expect, it, vi } from "vitest";
import {
  createPlanPreviewViewModel,
  planningWindowForDate,
  requestPlanPreview,
} from "./plan-preview-client";

const CREATED_AT = "2026-08-01T00:00:00.000Z";

const snapshot: LifeOSSnapshot = {
  schemaVersion: 1,
  events: [],
  tasks: [
    {
      id: "task-1",
      title: "Write project brief",
      estimatedMinutes: 60,
      priority: "high",
      schedulingType: "flexible",
      completed: false,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    },
  ],
  routines: [
    {
      id: "routine-1",
      title: "Evening reset",
      preferredWindow: { start: "18:00", end: "19:00" },
      daysOfWeek: [1],
      estimatedMinutes: 30,
      schedulingType: "fixed",
      active: true,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
    },
  ],
};

function plan(overrides: Partial<SchedulePlan> = {}): SchedulePlan {
  return {
    generatedAt: "2026-08-10T00:00:00.000Z",
    inputFingerprint: "1234567890abcdef",
    blocks: [],
    unscheduledEntityIds: [],
    unscheduled: [],
    ...overrides,
  };
}

describe("plan preview client", () => {
  it("requests the selected local day without mutating anything", async () => {
    const selectedDate = new Date(2026, 7, 10, 14, 30);
    const responsePlan = plan();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(responsePlan),
    );

    const result = await requestPlanPreview(selectedDate, {
      fetcher: fetcher as typeof fetch,
      workspaceId: "workspace_12345678901234567890",
      signal: new AbortController().signal,
    });

    expect(result).toEqual(responsePlan);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("/api/plan");
    expect(init?.method).toBe("POST");
    expect(init?.cache).toBe("no-store");
    expect(init?.headers).toMatchObject({
      "content-type": "application/json",
      "x-lifeos-workspace": "workspace_12345678901234567890",
    });
    expect(JSON.parse(String(init?.body))).toEqual({ window: planningWindowForDate(selectedDate) });
  });

  it("builds a chronological successful preview with task and routine titles", () => {
    const preview = createPlanPreviewViewModel(
      plan({
        blocks: [
          {
            id: "block-routine",
            entityId: "routine-1",
            entityType: "routine",
            start: "2026-08-10T18:00:00.000Z",
            end: "2026-08-10T18:30:00.000Z",
            reason: "Preferred routine window.",
          },
          {
            id: "block-task",
            entityId: "task-1",
            entityType: "task",
            start: "2026-08-10T09:00:00.000Z",
            end: "2026-08-10T10:00:00.000Z",
            reason: "High priority task.",
          },
        ],
      }),
      snapshot,
    );

    expect(preview.isEmpty).toBe(false);
    expect(preview.blocks.map((block) => block.title)).toEqual([
      "Write project brief",
      "Evening reset",
    ]);
    expect(preview.blocks.map((block) => block.schedulingType)).toEqual(["flexible", "fixed"]);
  });

  it("represents an empty plan explicitly", () => {
    expect(createPlanPreviewViewModel(plan(), snapshot)).toEqual({
      blocks: [],
      warnings: [],
      isEmpty: true,
    });
  });

  it("keeps complete unschedulable details attached to the user-facing item", () => {
    const preview = createPlanPreviewViewModel(
      plan({
        unscheduledEntityIds: ["task-1", "routine-1"],
        unscheduled: [
          {
            entityId: "task-1",
            entityType: "task",
            reason: "insufficient_capacity",
            detail: "No conflict-free 60-minute block fits in eligible planning time.",
          },
          {
            entityId: "routine-1",
            entityType: "routine",
            occurrenceDate: "2026-08-10",
            reason: "preferred_window_unavailable",
            detail: "The fixed preferred window does not have 30 free minutes.",
          },
        ],
      }),
      snapshot,
    );

    expect(preview.isEmpty).toBe(false);
    expect(preview.warnings).toEqual([
      expect.objectContaining({
        title: "Write project brief",
        reason: "insufficient_capacity",
      }),
      expect.objectContaining({
        title: "Evening reset",
        occurrenceDate: "2026-08-10",
        reason: "preferred_window_unavailable",
      }),
    ]);
  });

  it("surfaces request failure without falling back to a write path", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ error: "Planning service unavailable" }, { status: 503 }),
    );

    await expect(
      requestPlanPreview(new Date(2026, 7, 10), {
        fetcher: fetcher as typeof fetch,
        workspaceId: "workspace_12345678901234567890",
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("Planning service unavailable");

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("/api/plan");
    expect(fetcher.mock.calls[0][1]?.method).toBe("POST");
  });
});
