import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { deterministicUnderstanding, interpretCoordinatorInput } from "./browser-command-interpreter";
import type { BrowserCommandAdapter } from "./types";

const TUESDAY = new Date("2026-08-18T20:30:00.000Z");
const snapshot: LifeOSSnapshot = {
  schemaVersion: 2,
  events: [],
  tasks: [],
  routines: [],
  workSessions: [],
};

describe("natural event shorthand", () => {
  it("asks for a duration instead of silently defaulting an event to one hour", async () => {
    const result = await interpretCoordinatorInput({
      text: "sirius hall meeting sunday 4:30",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });

    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.pending.understanding).toMatchObject({
      kind: "create_event",
      title: "Sirius Hall Meeting",
    });
    expect(result.pending.understanding.end).toBeUndefined();
    expect(result.questions[0]).toMatchObject({ answersPath: "event.end", answerKind: "duration" });
    expect(result.questions[0].question).toBe("How long should Sirius Hall Meeting last?");
  });

  it("asks for optional details after the required event fields, then stores the answer as notes", async () => {
    const first = await interpretCoordinatorInput({
      text: "sirius hall meeting sunday 4:30",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });
    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;

    const second = await interpretCoordinatorInput({
      text: "45 minutes",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: first.pending,
    });
    expect(second.kind).toBe("clarification");
    if (second.kind !== "clarification") return;
    expect(second.questions[0].answersPath).toBe("event.notes");
    expect(second.questions[0].question).toContain("Anything else to add to Sirius Hall Meeting?");

    const third = await interpretCoordinatorInput({
      text: "Room 2.210, bring my laptop",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: second.pending,
    });
    expect(third.kind).toBe("command");
    if (third.kind !== "command" || third.intent.kind !== "create_event") return;

    expect(third.intent.event.title).toBe("Sirius Hall Meeting");
    expect(third.intent.event.notes).toBe("Room 2.210, bring my laptop");
    const startValue = third.intent.event.start;
    const endValue = third.intent.event.end;
    expect(startValue).toBeDefined();
    expect(endValue).toBeDefined();
    if (!startValue || !endValue) return;
    const start = new Date(startValue);
    expect(start.getDay()).toBe(0);
    expect(start.getHours()).toBe(16);
    expect(start.getMinutes()).toBe(30);
    expect(Date.parse(endValue) - Date.parse(startValue)).toBe(45 * 60_000);
  });

  it("does not invent today when a shorthand event has a time but no date", async () => {
    const interpret = vi.fn<BrowserCommandAdapter["interpret"]>().mockResolvedValue({
      kind: "create_event",
      summary: "Add an event.",
      title: "sirius hall 4:30 pm",
      start: "2026-08-18T16:30:00.000Z",
      end: "2026-08-18T17:30:00.000Z",
      confidence: 1,
    });
    const adapter: BrowserCommandAdapter = { id: "unsafe-test-model", interpret };

    const result = await interpretCoordinatorInput({
      text: "sirius hall 4:30 pm",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      adapter,
    });

    expect(interpret).toHaveBeenCalledOnce();
    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.pending.understanding.title).toBe("Sirius Hall");
    expect(result.pending.understanding.start).toBeUndefined();
    expect(result.questions[0].question).toContain("What day is Sirius Hall?");
    expect(result.questions[0].question).toContain("4:30 PM");
  });

  it("accepts no as the optional-details answer and creates the clean event", async () => {
    const first = await interpretCoordinatorInput({
      text: "sirius hall sunday 4:30 pm for 30 minutes",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });
    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;
    expect(first.questions[0].answersPath).toBe("event.notes");

    const second = await interpretCoordinatorInput({
      text: "no",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: first.pending,
    });
    expect(second.kind).toBe("command");
    if (second.kind !== "command" || second.intent.kind !== "create_event") return;
    expect(second.intent.event.title).toBe("Sirius Hall");
    expect(second.intent.event.notes).toBeUndefined();
  });

  it("asks only for the missing time when a bare meeting already includes its day", async () => {
    const result = await interpretCoordinatorInput({
      text: "sirius hall meeting sunday",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });

    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") return;
    expect(result.questions).toHaveLength(1);
    expect(result.questions[0].answersPath).toBe("event.start");
    expect(result.questions[0].question).toContain("Sirius Hall Meeting");
    expect(result.questions[0].question).toContain("Sunday");
  });

  it("does not turn questions about calendar events into create commands", () => {
    const understanding = deterministicUnderstanding("when is my meeting sunday?", TUESDAY);
    expect(understanding.kind).toBe("unknown");
  });
});
