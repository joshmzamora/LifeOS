import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { interpretCoordinatorInput } from "./browser-command-interpreter";

const EMPTY: LifeOSSnapshot = { schemaVersion: 2, events: [], tasks: [], routines: [], workSessions: [] };
const TUESDAY = new Date("2026-08-18T22:01:00-05:00");

describe("conversational fragments", () => {
  it("keeps a short subject in context instead of asking a context-free generic question", async () => {
    const first = await interpretCoordinatorInput({
      text: "sirius hall",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      conversationId: "fragment-flow",
    });

    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;
    expect(first.questions[0]?.question).toContain("Sirius Hall");
    expect(first.pending.originalText).toBe("sirius hall");
  });

  it("combines a later time with the original subject and asks for the still-missing day", async () => {
    const first = await interpretCoordinatorInput({
      text: "sirius hall",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      conversationId: "fragment-flow",
    });
    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;

    const second = await interpretCoordinatorInput({
      text: "4:30 pm",
      snapshot: EMPTY,
      preferences: DEFAULT_PREFERENCES,
      now: TUESDAY,
      pending: first.pending,
    });

    expect(second.kind).toBe("clarification");
    if (second.kind !== "clarification") return;
    expect(second.pending.understanding).toMatchObject({ kind: "create_event", title: "Sirius Hall" });
    expect(second.questions[0]?.answersPath).toBe("event.start");
    expect(second.questions[0]?.question).toContain("What day is Sirius Hall?");
    expect(second.questions[0]?.question).toContain("4:30 PM");
  });

  it("continues through day, duration, and optional details without losing the subject", async () => {
    const first = await interpretCoordinatorInput({ text: "sirius hall", snapshot: EMPTY, preferences: DEFAULT_PREFERENCES, now: TUESDAY });
    expect(first.kind).toBe("clarification");
    if (first.kind !== "clarification") return;

    const second = await interpretCoordinatorInput({ text: "4:30 pm", snapshot: EMPTY, preferences: DEFAULT_PREFERENCES, now: TUESDAY, pending: first.pending });
    expect(second.kind).toBe("clarification");
    if (second.kind !== "clarification") return;

    const third = await interpretCoordinatorInput({ text: "tomorrow", snapshot: EMPTY, preferences: DEFAULT_PREFERENCES, now: TUESDAY, pending: second.pending });
    expect(third.kind).toBe("clarification");
    if (third.kind !== "clarification") return;
    expect(third.questions[0]?.answersPath).toBe("event.end");
    expect(third.questions[0]?.question).toContain("How long should Sirius Hall last?");

    const fourth = await interpretCoordinatorInput({ text: "45 minutes", snapshot: EMPTY, preferences: DEFAULT_PREFERENCES, now: TUESDAY, pending: third.pending });
    expect(fourth.kind).toBe("clarification");
    if (fourth.kind !== "clarification") return;
    expect(fourth.questions[0]?.answersPath).toBe("event.notes");

    const fifth = await interpretCoordinatorInput({ text: "no", snapshot: EMPTY, preferences: DEFAULT_PREFERENCES, now: TUESDAY, pending: fourth.pending });
    expect(fifth.kind).toBe("command");
    if (fifth.kind !== "command" || fifth.intent.kind !== "create_event") return;
    expect(fifth.intent.event.title).toBe("Sirius Hall");
    expect(Date.parse(fifth.intent.event.end!) - Date.parse(fifth.intent.event.start!)).toBe(45 * 60_000);
  });
});
