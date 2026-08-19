import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { deterministicUnderstanding, interpretCoordinatorInput } from "./browser-command-interpreter";

const EMPTY: LifeOSSnapshot = { schemaVersion: 2, events: [], tasks: [], routines: [], workSessions: [] };
const TUESDAY = new Date("2026-08-18T15:04:00.000Z");

describe("natural dated event additions", () => {
  it("recognizes add physics on wednesday 19 as an event instead of unknown intent", () => {
    expect(deterministicUnderstanding("add physics on wednesday 19", TUESDAY)).toMatchObject({
      kind: "create_event",
      title: "Physics",
    });
  });

  it("preserves Wednesday while collecting the missing time, duration, and optional details", async () => {
    const first = await interpretCoordinatorInput({
      text: "add physics on wednesday 19",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      conversationId: "natural-add-flow",
    });

    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;
    expect(first.questions).toHaveLength(1);
    expect(first.questions[0]).toMatchObject({ answersPath: "event.start", answerKind: "time" });
    expect(first.questions[0].question).toContain("What time should Physics start");
    expect(first.questions[0].question).toContain("Wednesday");

    const second = await interpretCoordinatorInput({
      text: "3pm",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: first.pending,
    });

    expect(second.kind).toBe("clarification");
    if (second.kind !== "clarification") return;
    expect(second.questions[0]).toMatchObject({ answersPath: "event.end", answerKind: "duration" });
    expect(second.questions[0].question).toBe("How long should Physics last?");

    const third = await interpretCoordinatorInput({
      text: "1 hour",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: second.pending,
    });

    expect(third.kind).toBe("clarification");
    if (third.kind !== "clarification") return;
    expect(third.questions[0].answersPath).toBe("event.notes");

    const fourth = await interpretCoordinatorInput({
      text: "no",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: third.pending,
    });

    expect(fourth.kind).toBe("command");
    if (fourth.kind !== "command" || fourth.intent.kind !== "create_event") return;
    const { start: startIso, end: endIso } = fourth.intent.event;
    expect(startIso).toBeDefined();
    expect(endIso).toBeDefined();
    if (!startIso || !endIso) return;
    const start = new Date(startIso);
    const end = new Date(endIso);
    expect(fourth.intent.event.title).toBe("Physics");
    expect(start.getDay()).toBe(3);
    expect(start.getDate()).toBe(19);
    expect(start.getHours()).toBe(15);
    expect(end.getTime() - start.getTime()).toBe(60 * 60_000);
    expect(fourth.command.conversationId).toBe("natural-add-flow");
  });

  it("collects optional details after a complete natural event", async () => {
    const first = await interpretCoordinatorInput({
      text: "add physics on wednesday 19 at 3pm for two hours",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });

    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;
    expect(first.questions[0].answersPath).toBe("event.notes");

    const result = await interpretCoordinatorInput({
      text: "no",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: first.pending,
    });

    expect(result.kind).toBe("command");
    if (result.kind !== "command" || result.intent.kind !== "create_event") return;
    expect(result.intent.event.title).toBe("Physics");
    const { start, end } = result.intent.event;
    expect(start).toBeDefined();
    expect(end).toBeDefined();
    if (!start || !end) return;
    expect(Date.parse(end) - Date.parse(start)).toBe(2 * 60 * 60_000);
  });
});
