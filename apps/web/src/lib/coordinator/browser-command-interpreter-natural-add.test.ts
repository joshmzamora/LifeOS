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
      title: "physics",
    });
  });

  it("asks only for the missing time, then preserves Wednesday when the user replies 3pm", async () => {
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
    expect(first.questions[0].answersPath).toBe("event.start");
    expect(first.questions[0].question).toContain("What time should physics start");
    expect(first.questions[0].question).toContain("Wednesday");

    const second = await interpretCoordinatorInput({
      text: "3pm",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: first.pending,
    });

    expect(second.kind).toBe("command");
    if (second.kind !== "command" || second.intent.kind !== "create_event") return;
    const start = new Date(second.intent.event.start);
    const end = new Date(second.intent.event.end);
    expect(second.intent.event.title).toBe("physics");
    expect(start.getDay()).toBe(3);
    expect(start.getDate()).toBe(19);
    expect(start.getHours()).toBe(15);
    expect(end.getTime() - start.getTime()).toBe(60 * 60_000);
    expect(second.command.conversationId).toBe("natural-add-flow");
  });

  it("accepts a complete natural event in one turn", async () => {
    const result = await interpretCoordinatorInput({
      text: "add physics on wednesday 19 at 3pm for two hours",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });

    expect(result.kind).toBe("command");
    if (result.kind !== "command" || result.intent.kind !== "create_event") return;
    expect(result.intent.event.title).toBe("physics");
    expect(Date.parse(result.intent.event.end) - Date.parse(result.intent.event.start)).toBe(2 * 60 * 60_000);
  });
});
