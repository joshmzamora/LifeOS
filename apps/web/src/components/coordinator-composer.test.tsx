import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { LifeOSSnapshot } from "@lifeos/core";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import {
  beginCoordinatorSubmission,
  CoordinatorComposer,
  coordinatorExamples,
  endCoordinatorSubmission,
} from "./coordinator-composer";

const EMPTY: LifeOSSnapshot = { schemaVersion: 2, events: [], tasks: [], routines: [], workSessions: [] };

describe("conversational coordinator UI", () => {
  it("accepts only one submission when Enter and the form submit in the same event", () => {
    const submission = { current: false };

    expect(beginCoordinatorSubmission(submission)).toBe(true);
    expect(beginCoordinatorSubmission(submission)).toBe(false);
  });

  it("keeps the submission locked through the event, then accepts the next turn", async () => {
    const submission = { current: false };

    expect(beginCoordinatorSubmission(submission)).toBe(true);
    endCoordinatorSubmission(submission);
    expect(beginCoordinatorSubmission(submission)).toBe(false);

    await Promise.resolve();

    expect(beginCoordinatorSubmission(submission)).toBe(true);
  });

  it("offers an immediately actionable example in an empty workspace", () => {
    expect(coordinatorExamples(EMPTY)).toContain("I need to finish the safety report before Friday. It’ll take two hours.");
  });

  it("uses a real planned task instead of a hard-coded Physics example", () => {
    const examples = coordinatorExamples({
      ...EMPTY,
      tasks: [{
        id: "task-1", title: "Safety review", estimatedMinutes: 60, priority: "normal", schedulingType: "flexible", completed: false,
        createdAt: "2026-08-09T12:00:00.000Z", updatedAt: "2026-08-09T12:00:00.000Z",
      }],
      workSessions: [{
        id: "session-1", taskId: "task-1", plannedStart: "2026-08-10T16:00:00.000Z", plannedEnd: "2026-08-10T17:00:00.000Z", status: "planned",
        createdAt: "2026-08-09T12:00:00.000Z", updatedAt: "2026-08-09T12:00:00.000Z", planFingerprint: "plan",
        planningWindow: { start: "2026-08-10T12:00:00.000Z", end: "2026-08-10T22:00:00.000Z" },
        chunk: { index: 0, count: 1, plannedMinutes: 60 }, schedulerReason: "Scheduled.", provenance: { kind: "scheduler" },
      }],
    });
    expect(examples).toContain("Move Safety review to tomorrow.");
    expect(examples.join(" ")).not.toContain("physics");
  });

  it("renders conversational guidance instead of claiming every phrase is already understood", () => {
    const html = renderToStaticMarkup(createElement(CoordinatorComposer, {
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      onPropose: async () => { throw new Error("not submitted"); },
      onApply: async () => { throw new Error("not applied"); },
      onApplied: () => undefined,
    }));
    expect(html).toContain("Talk naturally. I’ll ask only for what’s missing.");
    expect(html).not.toContain("Understands here");
    expect(html).toContain("safety report");
  });
});
