import type { LifeOSSnapshot } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { describe, expect, it, vi } from "vitest";
import {
  createCommittedPlanViewModel,
  createPlanPreviewViewModel,
  planningWindowForDate,
  requestPlanPreview,
} from "./plan-preview-client";

const CREATED_AT = "2026-08-01T00:00:00.000Z";
const WORKSPACE_ID = "workspace_12345678901234567890";

const snapshot: LifeOSSnapshot = {
  schemaVersion: 2,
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
  workSessions: [],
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

const taskBlock = {
  id: "block-task",
  entityId: "session-1",
  entityType: "workSession" as const,
  taskId: "task-1",
  chunkIndex: 0,
  chunkCount: 1,
  start: "2026-08-10T09:00:00.000Z",
  end: "2026-08-10T10:00:00.000Z",
  reason: "High priority task.",
};

const routineBlock = {
  id: "block-routine",
  entityId: "routine-1",
  entityType: "routine" as const,
  start: "2026-08-10T18:00:00.000Z",
  end: "2026-08-10T18:30:00.000Z",
  reason: "Preferred routine window.",
};

function mockJsonResponse(body: unknown, init?: ResponseInit) {
  return vi.fn(async (...args: Parameters<typeof fetch>) => {
    void args;
    return Response.json(body, init);
  });
}

describe("plan preview client", () => {
  it("requests the selected local day without mutating anything", async () => {
    const selectedDate = new Date(2026, 7, 10, 14, 30);
    const responsePlan = plan();
    const fetcher = mockJsonResponse(responsePlan);

    const result = await requestPlanPreview(selectedDate, {
      fetcher: fetcher as typeof fetch,
      workspaceId: WORKSPACE_ID,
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
      "x-lifeos-workspace": WORKSPACE_ID,
    });
    expect(JSON.parse(String(init?.body))).toEqual({ window: planningWindowForDate(selectedDate) });
  });

  it("builds a chronological successful preview with task and routine titles", () => {
    const preview = createPlanPreviewViewModel(
      plan({ blocks: [routineBlock, taskBlock] }),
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

  it("surfaces preview request failure without falling back to a write path", async () => {
    const fetcher = mockJsonResponse({ error: "Planning service unavailable" }, { status: 503 });

    await expect(
      requestPlanPreview(new Date(2026, 7, 10), {
        fetcher: fetcher as typeof fetch,
        workspaceId: WORKSPACE_ID,
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow("Planning service unavailable");

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe("/api/plan");
    expect(fetcher.mock.calls[0][1]?.method).toBe("POST");
  });

  it("renders reloaded planned timing as committed blocks instead of preview blocks", () => {
    const reloaded: LifeOSSnapshot = {
      ...snapshot,
      workSessions: [
        {
          id: "session-1",
          taskId: "task-1",
          plannedStart: taskBlock.start,
          plannedEnd: taskBlock.end,
          status: "in_progress",
          actual: { startedAt: "2026-08-10T09:02:00.000Z" },
          createdAt: "2026-08-09T18:40:00.000Z",
          updatedAt: "2026-08-10T09:02:00.000Z",
          planFingerprint: "1234567890abcdef",
          planningWindow: { start: "2026-08-10T00:00:00.000Z", end: "2026-08-11T00:00:00.000Z" },
          chunk: { index: 0, count: 1, plannedMinutes: 60 },
          schedulerReason: "Committed from an applied LifeOS plan.",
          provenance: { kind: "scheduler" },
        },
      ],
    };

    expect(createCommittedPlanViewModel(reloaded, new Date(2026, 7, 10))).toEqual([
      expect.objectContaining({
        id: "session-1",
        title: "Write project brief",
        entityType: "workSession",
        planFingerprint: "1234567890abcdef",
        startedAt: "2026-08-10T09:02:00.000Z",
      }),
    ]);
  });
});
