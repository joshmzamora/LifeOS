import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { deterministicUnderstanding, interpretCoordinatorInput } from "./browser-command-interpreter";

const TUESDAY = new Date("2026-08-18T20:30:00.000Z");
const snapshot: LifeOSSnapshot = {
  schemaVersion: 2,
  events: [],
  tasks: [],
  routines: [],
  workSessions: [],
};

describe("natural event shorthand", () => {
  it("treats a dated meeting phrase as a high-confidence create-event command", async () => {
    const result = await interpretCoordinatorInput({
      text: "sirius hall meeting sunday 4:30",
      snapshot,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
    });

    expect(result.kind).toBe("command");
    if (result.kind !== "command" || result.intent.kind !== "create_event") return;

    expect(result.intent.event.title).toBe("sirius hall meeting");
    const start = new Date(result.intent.event.start);
    expect(start.getDay()).toBe(0);
    expect(start.getHours()).toBe(16);
    expect(start.getMinutes()).toBe(30);
    expect(Date.parse(result.intent.event.end) - Date.parse(result.intent.event.start)).toBe(60 * 60_000);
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
    expect(result.questions[0].question).toContain("sirius hall meeting");
    expect(result.questions[0].question).toContain("Sunday");
  });

  it("does not turn questions about calendar events into create commands", () => {
    const understanding = deterministicUnderstanding("when is my meeting sunday?", TUESDAY);
    expect(understanding.kind).toBe("unknown");
  });
});
