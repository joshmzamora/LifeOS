import { describe, expect, it, vi } from "vitest";
import {
  LifeChangeRequestError,
  createManualCommand,
  requestLifeChangeProposal,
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
