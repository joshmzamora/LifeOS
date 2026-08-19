import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import type { CoordinatorPendingClarification } from "./types";
import { interpretCoordinatorInput } from "./browser-command-interpreter";

const EMPTY: LifeOSSnapshot = { schemaVersion: 2, events: [], tasks: [], routines: [], workSessions: [] };
const TUESDAY = new Date("2026-08-18T22:59:00-05:00");

describe("compact event dates and corrections", () => {
  it("treats a trailing day number after a clock as the event date, not part of the title", async () => {
    const result = await interpretCoordinatorInput({
      text: "event 5:30 pm 20",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });

    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.pending.understanding).toMatchObject({ kind: "create_event", title: "Event" });
    expect(result.questions[0]?.answersPath).toBe("event.end");
    expect(result.questions[0]?.question).toContain("How long should Event last?");
    const understanding = result.pending.understanding;
    if (understanding.kind !== "create_event" || !understanding.start) return;
    const start = new Date(understanding.start);
    expect(start.getMonth()).toBe(7);
    expect(start.getDate()).toBe(20);
    expect(start.getHours()).toBe(17);
    expect(start.getMinutes()).toBe(30);
  });

  it("understands month-name dates without putting them in the title", async () => {
    const result = await interpretCoordinatorInput({
      text: "event 5:30 pm aug 20",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });

    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.pending.understanding).toMatchObject({ kind: "create_event", title: "Event" });
    expect(result.questions[0]?.answersPath).toBe("event.end");
  });

  it("accepts a date and title correction in the same follow-up", async () => {
    const pending: CoordinatorPendingClarification = {
      conversationId: "correction-flow",
      originalText: "event 5:30 pm 20",
      understanding: {
        kind: "create_event",
        summary: "Add a fixed calendar event.",
        title: "Event 20",
        confidence: 0.84,
      },
    };

    const result = await interpretCoordinatorInput({
      text: "aug 20, it's called event not event 20",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending,
    });

    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.pending.understanding).toMatchObject({ kind: "create_event", title: "Event" });
    expect(result.questions[0]?.answersPath).toBe("event.end");
    expect(result.questions[0]?.question).toContain("How long should Event last?");
  });
});
