import { describe, expect, it } from "vitest";
import type { XpEvent } from "@/lib/storage/shared-suite";
import { FISH_GOAL, HOOP_GOAL, ORCA_DEFAULT_NAME, TIDE_WORLD, orcaMood, orcaState, momentLine, newsLine, stageForXp, tideHour, trickForWorkout, unseenMoments } from "./orca";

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

  it("doesn't count last week's chore, seen late, toward this week", () => {
    const chore = event("c1", "joel", "chore", 10, "2026-12-13T20:00:00Z");
    const line = (now: string) => { const state = orcaState({ xpEvents: [chore] }, new Date(now)); return momentLine(state.moments[0], state, "josh"); };
    expect(line("2026-12-13T23:00:00Z")).toBe("Joel fed Tide · 1 of 6 fish");
    // Sunday 7:00 PM CST is still this week in Dallas; Monday 12:00 AM CST rolls over.
    expect(line("2026-12-14T01:00:00Z")).toBe("Joel fed Tide · 1 of 6 fish");
    expect(line("2026-12-14T06:00:00Z")).toBe("Joel fed Tide");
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

  it("keeps what every met weekly goal brought, however quiet this week is", () => {
    const week = (monday: string, chores: number, workouts: number) => [
      ...Array.from({ length: chores }, (_, i) => event(`${monday}c${i}`, "josh", "chore", 10, `${monday}T1${i % 10}:00:00Z`)),
      ...Array.from({ length: workouts }, (_, i) => event(`${monday}g${i}`, "joel", "gym", 50, `${monday}T1${i % 10}:30:00Z`)),
    ];
    expect(orcaState({ xpEvents: [] }, NOW)).toMatchObject({ goalsMet: 0, world: [], nextThing: { id: "kelp" } });
    const state = orcaState({ xpEvents: [...week("2026-11-16", 6, 6), ...week("2026-11-23", 9, 2), ...week("2026-11-30", 5, 7)] }, NOW);
    expect(state.goalsMet).toBe(4);
    expect(state.world.map(({ id }) => id)).toEqual(["kelp", "coral", "shoal"]);
    expect(state.nextThing?.id).toBe("shells");
    expect(TIDE_WORLD.map(({ goals }) => goals)).toEqual([...TIDE_WORLD.map(({ goals }) => goals)].sort((a, b) => a - b));
  });

  it("says what roommates did since the last visit, late ones too, and nothing about you or a quiet time", () => {
    const state = orcaState({ xpEvents: [
      event("c1", "joel", "chore", 10, "2026-12-09T10:00:00Z"), event("c2", "joel", "chore", 10, "2026-12-09T11:00:00Z"),
      event("g1", "arav", "gym", 55, "2026-12-09T20:00:00Z"), event("c3", "josh", "chore", 10, "2026-12-10T10:00:00Z"),
    ] }, NOW);
    const since = (at: string, known: string[]) => newsLine(state, "josh", unseenMoments(state.moments, at, known));
    expect(since("2026-12-08T00:00:00Z", [])).toBe("Joel fed Tide 2 times. Arav worked out.");
    expect(since("2026-12-09T21:00:00Z", ["c1", "c2", "g1"])).toBeNull();
    // Joel's phone was offline when the last visit happened.
    expect(since("2026-12-09T21:00:00Z", ["c1", "g1"])).toBe("Joel fed Tide.");
  });

  it("follows the suite's own clock", () => {
    const at = (hour: number, month = 11) => tideHour(new Date(2026, month, 10, hour));
    expect([at(3), at(7), at(13), at(17), at(20), at(23)]).toEqual([
      { daytime: "night", asleep: true }, { daytime: "dusk", asleep: false }, { daytime: "day", asleep: false },
      { daytime: "dusk", asleep: false }, { daytime: "night", asleep: false }, { daytime: "night", asleep: true }]);
    expect(at(17, 6).daytime).toBe("day");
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
