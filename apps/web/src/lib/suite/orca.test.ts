import { describe, expect, it } from "vitest";
import type { XpEvent } from "@/lib/storage/shared-suite";
import { FISH_GOAL, HOOP_GOAL, ORCA_DEFAULT_NAME, orcaMood, orcaState, stageForXp, trickForWorkout } from "./orca";

const event = (id: string, actor: XpEvent["actor"], kind: XpEvent["kind"], xp: number, at: string, refId = id): XpEvent =>
  ({ id, actor, kind, xp, at, refId });

// Thursday of the week starting Monday 2026-12-07.
const NOW = new Date("2026-12-10T18:00:00Z");

describe("shared orca", () => {
  it("counts each chore and workout once for the whole suite, net of undo", () => {
    const state = orcaState({ xpEvents: [
      event("c1", "josh", "chore", 10, "2026-12-08T10:00:00Z", "weekly:trash"),
      event("c1-undo", "josh", "chore-reversal", -10, "2026-12-08T10:05:00Z", "weekly:trash"),
      event("c2", "joel", "chore", 15, "2026-12-09T10:00:00Z", "weekly:vacuum"),
      event("g1", "arav", "gym", 55, "2026-12-09T20:00:00Z", "workout-1"),
      event("g2", "arav", "gym", 40, "2026-12-01T20:00:00Z", "workout-0"),
    ] }, NOW);
    expect(state.fish).toBe(1);
    expect(state.hoops).toBe(1);
    expect(state.lifetimeHoops).toBe(2);
    expect(state.helpers.find((helper) => helper.actor === "joel")).toEqual({ actor: "joel", fish: 1, hoops: 0 });
    expect(state.moments.map((moment) => moment.kind)).toEqual(["trained", "fed", "trained"]);
    expect(state.name).toBe(ORCA_DEFAULT_NAME);
  });

  it("credits the new helper when a different person redoes a chore", () => {
    const state = orcaState({ xpEvents: [
      event("1", "joel", "chore", 10, "2026-12-06T00:00:00Z", "trash"),
      event("2", "joel", "chore-reversal", -10, "2026-12-07T00:00:00Z", "trash"),
      event("3", "arav", "chore", 10, NOW.toISOString(), "trash"),
    ] }, NOW);
    expect(state.moments.map((m) => m.actor)).toEqual(["arav"]);
    expect(state.fish).toBe(1);
  });

  it("uses the stored name", () => {
    expect(orcaState({ xpEvents: [], pet: { name: "Willow" } }, NOW)).toMatchObject({ name: "Willow", named: true });
  });

  it("grows by lifetime XP and never shrinks below a calf", () => {
    expect(stageForXp(0).stage.id).toBe("calf");
    expect(stageForXp(399).next?.id).toBe("juvenile");
    expect(stageForXp(400).stage.id).toBe("juvenile");
    expect(stageForXp(99_999)).toMatchObject({ next: null, progress: 1 });
    expect(orcaState({ xpEvents: [event("x", "josh", "gym-reversal", -50, "2026-12-08T00:00:00Z")] }, NOW).totalXp).toBe(0);
  });

  it("judges the week against how much of it has passed, and is never sad", () => {
    const monday = new Date("2026-12-07T12:00:00Z");
    expect(orcaMood(0, 0, monday, "Tide").mood).toBe("content");
    expect(orcaMood(1, 1, monday, "Tide").mood).toBe("happy");
    expect(orcaMood(FISH_GOAL, HOOP_GOAL, NOW, "Tide").mood).toBe("thrilled");
    const sunday = new Date("2026-12-13T12:00:00Z");
    expect(orcaMood(0, 0, sunday, "Tide").mood).toBe("waiting");
    for (const mood of [orcaMood(0, 0, NOW, "Tide"), orcaMood(0, 6, NOW, "Tide")]) {
      expect(mood.line).not.toMatch(/sad|sick|hungry|die|starv/i);
    }
  });

  it("learns tricks from lifetime hoops and shows them off in turn", () => {
    expect(trickForWorkout(1)).toBe("hoop");
    expect([10, 25, 50].map(trickForWorkout)).toEqual(["spin", "splash", "flip"]);
    expect(new Set([10, 11].map(trickForWorkout))).toEqual(new Set(["hoop", "spin"]));
    expect(orcaState({ xpEvents: [] }, NOW).tricks.filter((trick) => trick.learned).map((trick) => trick.id)).toEqual(["hoop"]);
  });
});
