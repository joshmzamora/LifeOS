import type { LifeOSSnapshot } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import { describe, expect, it, vi } from "vitest";
import {
  createCommittedPlanViewModel,
  createPlanPreviewViewModel,
  planningWindowForDate,
  PlanApplyRequestError,
  requestApplyPlan,
  requestPlanPreview,
} from "./plan-preview-client";

const CREATED_AT = "2026-08-01T00:00:00.000Z";
const WORKSPACE_ID = "workspace_12345678901234567890";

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

const taskBlock = {
  id: "block-task",
  entityId: "task-1",
  entityType: "task" as const,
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

describe("plan preview client", () => {
  it("requests the selected local day without mutating anything", async () => {
    const selectedDate = new Date(2026, 7, 10, 14, 30);
    const responsePlan = plan();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(responsePlan),
    );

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
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ error: "Planning service unavailable" }, { status: 503 }),
    );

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

  it("applies exactly the accepted proposed blocks using the preview fingerprint", async () => {
    const selectedDate = new Date(2026, 7, 10, 14, 30);
    const responsePlan = plan({ blocks: [taskBlock, routineBlock] });
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({
        status: "applied",
        inputFingerprint: responsePlan.inputFingerprint,
        acceptedBlockIds: [taskBlock.id],
        appliedAt: "2026-08-09T18:40:00.000Z",
        blocks: [taskBlock],
      }),
    );

    const result = await requestApplyPlan(selectedDate, responsePlan, [taskBlock.id], {
      fetcher: fetcher as typeof fetch,
      workspaceId: WORKSPACE_ID,
      signal: new AbortController().signal,
    });

    expect(result.status).toBe("applied");
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("/api/plan/apply");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      window: planningWindowForDate(selectedDate),
      inputFingerprint: responsePlan.inputFingerprint,
      acceptedBlockIds: [taskBlock.id],
    });
  });

  it("treats an already-applied response as a successful idempotent apply", async () => {
    const responsePlan = plan({ blocks: [taskBlock] });
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({
        status: "already_applied",
        inputFingerprint: responsePlan.inputFingerprint,
        acceptedBlockIds: [taskBlock.id],
        appliedAt: "2026-08-09T18:40:00.000Z",
        blocks: [taskBlock],
      }),
    );

    const result = await requestApplyPlan(new Date(2026, 7, 10), responsePlan, undefined, {
      fetcher: fetcher as typeof fetch,
      workspaceId: WORKSPACE_ID,
      signal: new AbortController().signal,
    });

    expect(result.status).toBe("already_applied");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("preserves stale-plan error codes for Today to request a rebuild", async () => {
    const responsePlan = plan({ blocks: [taskBlock] });
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(
        {
          code: "stale_plan",
          error: "The workspace changed after this preview was generated.",
        },
        { status: 409 },
      ),
    );

    let caught: unknown;
    try {
      await requestApplyPlan(new Date(2026, 7, 10), responsePlan, undefined, {
        fetcher: fetcher as typeof fetch,
        workspaceId: WORKSPACE_ID,
        signal: new AbortController().signal,
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(PlanApplyRequestError);
    expect(caught).toMatchObject({ code: "stale_plan", status: 409 });
  });

  it("preserves invalid-selection errors for partial apply failures", async () => {
    const responsePlan = plan({ blocks: [taskBlock, routineBlock] });
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(
        {
          code: "invalid_plan_selection",
          error: "One or more accepted blocks are not part of the current canonical plan.",
        },
        { status: 400 },
      ),
    );

    let caught: unknown;
    try {
      await requestApplyPlan(new Date(2026, 7, 10), responsePlan, ["block-invalid"], {
        fetcher: fetcher as typeof fetch,
        workspaceId: WORKSPACE_ID,
        signal: new AbortController().signal,
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(PlanApplyRequestError);
    expect(caught).toMatchObject({ code: "invalid_plan_selection", status: 400 });
  });

  it("renders reloaded planned timing as committed blocks instead of preview blocks", () => {
    const reloaded: LifeOSSnapshot = {
      ...snapshot,
      tasks: [
        {
          ...snapshot.tasks[0],
          planned: [
            {
              blockId: taskBlock.id,
              start: taskBlock.start,
              end: taskBlock.end,
              planFingerprint: "1234567890abcdef",
              appliedAt: "2026-08-09T18:40:00.000Z",
            },
          ],
        },
      ],
    };

    expect(createCommittedPlanViewModel(reloaded, new Date(2026, 7, 10))).toEqual([
      expect.objectContaining({
        id: taskBlock.id,
        title: "Write project brief",
        entityType: "task",
        planFingerprint: "1234567890abcdef",
      }),
    ]);
  });
});
