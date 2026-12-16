import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import {
  LifeChangeRequestError,
  createManualCommand,
  requestLifeChangeProposal,
  requestTaskProposal,
  reviewSummaryForIntent,
} from "./life-change-client";

describe("life change client connection errors", () => {
  it("turns a fetch failure into an explicit reconnect error", async () => {
    const command = createManualCommand(
      { kind: "set_task_status", taskId: "task-1", status: "completed" },
      "Complete this task.",
      { id: "command-1", receivedAt: "2026-08-10T18:00:00.000Z" },
    );
    const fetcher = vi.fn(async () => { throw new TypeError("Failed to fetch"); });

    await expect(requestLifeChangeProposal(command, {
      fetcher: fetcher as typeof fetch,
      workspaceId: "workspace_12345678",
    })).rejects.toMatchObject({
      name: "LifeChangeRequestError",
      code: "connection_unavailable",
      status: undefined,
    });
  });

  it("preserves permanent HTTP errors instead of classifying them as offline", async () => {
    const command = createManualCommand(
      { kind: "set_task_status", taskId: "task-1", status: "completed" },
      "Complete this task.",
      { id: "command-2", receivedAt: "2026-08-10T18:00:00.000Z" },
    );
    const fetcher = vi.fn(async () => Response.json(
      { code: "stale_proposal", error: "The workspace changed." },
      { status: 409 },
    ));

    try {
      await requestLifeChangeProposal(command, {
        fetcher: fetcher as typeof fetch,
        workspaceId: "workspace_12345678",
      });
      throw new Error("Expected request to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(LifeChangeRequestError);
      expect(error).toMatchObject({
        code: "stale_proposal",
        status: 409,
        message: "The workspace changed.",
      });
    }
  });
});

describe("proposal review summaries", () => {
  it("shows the exact event and time instead of a generic calendar summary", () => {
    const fallback = "Add a fixed calendar event.";
    const summary = reviewSummaryForIntent({
      kind: "create_event",
      event: {
        title: "physics",
        start: "2026-08-19T20:00:00.000Z",
        end: "2026-08-19T21:00:00.000Z",
        category: "Personal",
        schedulingType: "fixed",
      },
    }, fallback);

    expect(summary).not.toBe(fallback);
    expect(summary).toContain("Add physics");
    expect(summary).toContain("Aug 19");
    expect(summary).toContain("–");
  });

  it("keeps the supplied summary when event details are incomplete", () => {
    expect(reviewSummaryForIntent({
      kind: "create_event",
      event: { title: "physics" },
    }, "Add a fixed calendar event.")).toBe("Add a fixed calendar event.");
  });
});

describe("finding time for a new task", () => {
  it.each([
    ["today when the selected day has passed", new Date(2026, 8, 21, 8, 0), 23],
    ["the selected day when it is still ahead", new Date(2026, 8, 25, 0, 0), 25],
  ])("searches %s", async (_label, selectedDate, expectedDay) => {
    vi.useFakeTimers({ now: new Date(2026, 8, 23, 14, 12), toFake: ["Date"] });
    try {
      const fetcher = vi.fn(async (_path: string, init: RequestInit) => {
        void init;
        return Response.json({});
      });
      await requestTaskProposal(
        { title: "Essay", estimatedMinutes: 60, priority: "normal", schedulingType: "flexible" },
        "capture_and_schedule",
        selectedDate,
        DEFAULT_PREFERENCES,
        { fetcher: fetcher as unknown as typeof fetch, workspaceId: "workspace_12345678" },
      );
      const { command } = JSON.parse(String(fetcher.mock.calls[0][1].body));
      expect(command.intent.schedule.window).toEqual({
        start: new Date(2026, 8, expectedDay).toISOString(),
        end: new Date(2026, 8, expectedDay + 1).toISOString(),
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
