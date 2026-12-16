import { describe, expect, it } from "vitest";
import {
  actorStreaks,
  currentWeeklyStreak,
  evaluateBadges,
  gymXpForWorkout,
  leaderboard,
  levelForXp,
  qualifiedChoreWeeks,
  weeklyQuestProgress,
  xpTotals,
  type GymXpInput,
} from "./gamification";
import { generateInstances, type SuiteInstance } from "./suite-model";
import type { SuiteState, XpEvent } from "@/lib/storage/shared-suite";

const NOW = new Date("2026-12-10T12:00:00.000Z");

function choreEvent(id: string, actor: XpEvent["actor"], templateId: string, at: string): XpEvent {
  return { id, actor, kind: "chore", refId: `weekly:x:${templateId}`, templateId, xp: 15, at };
}

function gymEvent(id: string, actor: XpEvent["actor"], at: string, extra: Partial<XpEvent> = {}): XpEvent {
  return { id, actor, kind: "gym", refId: `workout-${id}`, xp: 40, at, ...extra };
}

describe("levelForXp", () => {
  it("follows the published thresholds", () => {
    expect(levelForXp(0)).toMatchObject({ level: 1, threshold: 0, nextThreshold: 100, progress: 0 });
    expect(levelForXp(99).level).toBe(1);
    expect(levelForXp(100)).toMatchObject({ level: 2, threshold: 100, progress: 0 });
    expect(levelForXp(175)).toMatchObject({ level: 2, progress: 0.5, xpToNext: 75 });
    expect(levelForXp(700).level).toBe(5);
    expect(levelForXp(3200).level).toBe(10);
    expect(levelForXp(5000).level).toBe(12);
  });
});

describe("xpTotals", () => {
  it("splits chore and gym XP and nets reversals", () => {
    const events: XpEvent[] = [
      choreEvent("1", "joel", "vacuum", "2026-12-08T10:00:00Z"),
      { ...choreEvent("2", "joel", "vacuum", "2026-12-08T11:00:00Z"), kind: "chore-reversal", xp: -15 },
      gymEvent("3", "joel", "2026-12-09T10:00:00Z"),
      { id: "4", actor: "joel", kind: "quest", refId: "westside-2", xp: 40, at: "2026-12-09T12:00:00Z" },
      choreEvent("5", "arav", "trash-mon", "2026-12-08T10:00:00Z"),
    ];
    const totals = xpTotals(events);
    expect(totals.joel).toEqual({ total: 80, chore: 0, gym: 40 });
    expect(totals.arav).toEqual({ total: 15, chore: 15, gym: 0 });
    expect(totals.josh).toEqual({ total: 0, chore: 0, gym: 0 });
  });
});

describe("weekly streaks", () => {
  it("forgives one missed week and never breaks on the open week", () => {
    const qualified = new Set(["2026-11-16", "2026-11-30", "2026-12-07"]);
    expect(currentWeeklyStreak(qualified, NOW)).toBe(3);
    const broken = new Set(["2026-11-16", "2026-11-23"]);
    expect(currentWeeklyStreak(broken, NOW)).toBe(0);
    const openCurrent = new Set(["2026-11-30", "2026-12-07"]);
    expect(currentWeeklyStreak(openCurrent, new Date("2026-12-16T12:00:00Z"))).toBe(2);
  });

  it("keeps the 4-week badge after a streak that used its forgiven week ends", () => {
    const xpEvents = ["2026-08-03", "2026-08-10", "2026-08-24", "2026-08-31"].flatMap((week) =>
      [gymEvent(`${week}-a`, "joel", `${week}T10:00:00Z`), gymEvent(`${week}-b`, "joel", `${week}T11:00:00Z`)]);
    const earned = (now: string) => evaluateBadges({ instances: [], xpEvents }, "joel", new Date(now))
      .find((badge) => badge.id === "consistent-4")!.unlocked;
    expect(earned("2026-09-03T12:00:00Z")).toBe(true);
    expect(earned("2026-12-10T12:00:00Z")).toBe(true);
  });

  it("counts gym weeks at two workouts and chore weeks when assigned work is fulfilled", () => {
    const events: XpEvent[] = [
      gymEvent("a", "joel", "2026-12-08T10:00:00Z"),
      gymEvent("b", "joel", "2026-12-09T10:00:00Z"),
      gymEvent("c", "joel", "2026-12-01T10:00:00Z"),
      gymEvent("d", "arav", "2026-12-08T10:00:00Z"),
    ];
    const state: SuiteState = { instances: [], xpEvents: events };
    expect(actorStreaks(state, "joel", NOW).gym).toBe(1);
    expect(actorStreaks(state, "arav", NOW).gym).toBe(0);

    const instances = generateInstances(["2026-12-07"], []).map((instance): SuiteInstance =>
      instance.assignee === "joel" ? { ...instance, completedBy: "arav" } : instance);
    const choreState: SuiteState = { instances, xpEvents: [] };
    expect(qualifiedChoreWeeks(instances, "joel")).toEqual(new Set(["2026-12-07"]));
    expect(actorStreaks(choreState, "joel", NOW).chores).toBe(1);
  });
});

describe("badges", () => {
  it("unlocks earned badges from real events and instances", () => {
    const events: XpEvent[] = [];
    for (let index = 0; index < 10; index += 1) {
      events.push({ ...choreEvent(`trash-${index}`, "joel", "trash-mon", "2026-12-08T10:00:00Z"), refId: `trash-run-${index}` });
    }
    for (let index = 0; index < 10; index += 1) {
      events.push(gymEvent(`rcw-${index}`, "joel", "2026-12-09T10:00:00Z", { rcw: true, xp: 55 }));
    }
    events.push(gymEvent("pr-1", "joel", "2026-12-09T11:00:00Z", { pr: true, xp: 70 }));
    const state: SuiteState = { instances: [], xpEvents: events };
    const badges = evaluateBadges(state, "joel", NOW);
    const byId = new Map(badges.map((badge) => [badge.id, badge.unlocked]));
    expect(badges).toHaveLength(12);
    expect(byId.get("trash-captain")).toBe(true);
    expect(byId.get("west-regular")).toBe(true);
    expect(byId.get("pr-crusher")).toBe(true);
    expect(byId.get("first-sweep")).toBe(true);
    expect(byId.get("bathroom-boss")).toBe(false);
    expect(byId.get("level-10")).toBe(false);
  });
});

describe("quests and leaderboard", () => {
  it("tracks quest progress per actor and week", () => {
    const instances = generateInstances(["2026-12-07"], []);
    const joelAssigned = instances.filter((instance) => instance.assignee === "joel");
    const filled: SuiteInstance[] = instances.map((instance) =>
      instance.assignee === "joel" ? { ...instance, completedBy: "joel" } : instance);
    const events: XpEvent[] = [
      gymEvent("w1", "joel", "2026-12-08T10:00:00Z", { rcw: true }),
      gymEvent("w2", "joel", "2026-12-09T10:00:00Z", { rcw: true }),
      choreEvent("t1", "joel", "trash-mon", "2026-12-08T10:00:00Z"),
    ];
    const quests = weeklyQuestProgress({ instances: filled, xpEvents: events }, "joel", NOW);
    const westside = quests.find((quest) => quest.id === "westside-2")!;
    expect(westside).toMatchObject({ progress: 2, goal: 2, complete: true, claimed: false, rewardXp: 40 });
    const cleanSweep = quests.find((quest) => quest.id === "clean-sweep")!;
    expect(cleanSweep).toMatchObject({ progress: joelAssigned.length, complete: true });
    const trashTrio = quests.find((quest) => quest.id === "trash-trio")!;
    expect(trashTrio).toMatchObject({ progress: 1, goal: 1, complete: true });
  });

  it("counts any workout once and removes undone progress across quests, badges and streaks", () => {
    const at = NOW.toISOString();
    const first = gymEvent("a", "arav", at);
    const second = gymEvent("b", "arav", at, { pr: true });
    const trash = choreEvent("c", "arav", "trash-mon", at);
    const state: SuiteState = { instances: [], xpEvents: [first, second, trash] };
    const quests = () => weeklyQuestProgress(state, "arav", NOW);
    expect(quests().find((q) => q.id === "westside-2")?.complete).toBe(true);
    state.xpEvents.push(
      { ...second, id: "undo", xp: -40, kind: "gym-reversal" },
      { ...trash, id: "undo-trash", xp: -15, kind: "chore-reversal" },
    );
    expect(quests().map((q) => [q.id, q.progress])).toEqual([["westside-2", 1]]);
    expect(actorStreaks(state, "arav", NOW).gym).toBe(0);
    expect(evaluateBadges(state, "arav", NOW).filter((b) => b.unlocked)).toEqual([]);
    state.xpEvents.push({ ...second, id: "restore" });
    expect(actorStreaks(state, "arav", NOW).gym).toBe(1);
  });

  it("only offers the open trash run to the assigned roommate", () => {
    const instances = generateInstances(["2026-12-07"], []);
    const assignee = instances.find((item) => item.templateId === "trash-mon")!.assignee;
    for (const actor of ["joel", "josh", "arav"] as const) {
      expect(weeklyQuestProgress({ instances, xpEvents: [] }, actor, NOW)
        .some((quest) => quest.id === "trash-trio")).toBe(actor === assignee);
    }
  });

  it("takes undone XP out of the week that earned it, not the week of the undo", () => {
    const deepClean: XpEvent = { id: "deep", actor: "joel", kind: "chore", refId: "monthly:2026-12:fridge", templateId: "fridge", xp: 25, at: "2026-12-05T10:00:00Z" };
    const state: SuiteState = { instances: [], xpEvents: [
      deepClean,
      choreEvent("c1", "joel", "vacuum", "2026-12-08T10:00:00Z"),
      { ...deepClean, id: "deep-undo", kind: "chore-reversal", xp: -25, at: "2026-12-09T10:00:00Z" },
    ] };
    expect(leaderboard(state, "week", NOW).find((row) => row.actor === "joel")!.total).toBe(15);
    expect(leaderboard(state, "week", new Date("2026-12-05T12:00:00Z")).find((row) => row.actor === "joel")!.total).toBe(0);
    expect(leaderboard(state, "all", NOW).find((row) => row.actor === "joel")!.total).toBe(15);
  });

  it("keeps a deleted and restored workout in the week it was logged", () => {
    const old = [gymEvent("a", "arav", "2026-12-01T10:00:00Z"), gymEvent("b", "arav", "2026-12-02T10:00:00Z")];
    const state: SuiteState = { instances: [], xpEvents: [
      ...old,
      ...old.map((item): XpEvent => ({ ...item, id: `undo-${item.id}`, kind: "gym-reversal", xp: -40, at: NOW.toISOString() })),
      ...old.map((item): XpEvent => ({ ...item, id: `restore-${item.id}`, at: NOW.toISOString() })),
    ] };
    expect(weeklyQuestProgress(state, "arav", NOW).find((quest) => quest.id === "westside-2")).toMatchObject({ progress: 0, complete: false });
    expect(leaderboard(state, "week", NOW).find((row) => row.actor === "arav")!.total).toBe(0);
    expect(xpTotals(state.xpEvents).arav.total).toBe(80);
    expect(actorStreaks(state, "arav", NOW).gym).toBe(1);
  });

  it("ranks the leaderboard and filters to the current week", () => {
    const events: XpEvent[] = [
      gymEvent("old", "arav", "2026-11-20T10:00:00Z", { xp: 200 }),
      gymEvent("new", "joel", "2026-12-09T10:00:00Z", { xp: 55 }),
      choreEvent("c1", "joel", "vacuum", "2026-12-08T10:00:00Z"),
    ];
    const state: SuiteState = { instances: [], xpEvents: events };
    const week = leaderboard(state, "week", NOW);
    expect(week[0].actor).toBe("joel");
    expect(week[0].total).toBe(70);
    const all = leaderboard(state, "all", NOW);
    expect(all[0].actor).toBe("arav");
    expect(all[0].level).toBe(2);
  });
});

describe("gymXpForWorkout", () => {
  const set = (weight: number | null, reps: number | null) => ({ completed: true, type: "working", weight, reps });

  it("pays base plus per-set XP capped at +30", () => {
    const workout: GymXpInput = {
      exercises: [{ exerciseId: "bench", sets: [set(100, 5), set(100, 5), set(100, 5), set(100, 5), set(100, 5), set(100, 5), set(100, 5), set(100, 5)] }],
    };
    expect(gymXpForWorkout(workout, [])).toEqual({ xp: 70, workingSets: 8, cardioOnly: false, pr: false });
    const small: GymXpInput = { exercises: [{ exerciseId: "bench", sets: [set(100, 5)] }] };
    expect(gymXpForWorkout(small, []).xp).toBe(45);
  });

  it("pays a flat cardio-only award and ignores warmups", () => {
    const cardio: GymXpInput = {
      exercises: [{ exerciseId: "treadmill", sets: [{ completed: true, type: "working", weight: null, reps: null, cardio: { durationSeconds: 600 } }] }],
    };
    expect(gymXpForWorkout(cardio, [])).toMatchObject({ xp: 25, cardioOnly: true });
    const warmupOnly: GymXpInput = {
      exercises: [{ exerciseId: "bench", sets: [{ completed: true, type: "warmup", weight: 45, reps: 8 }, set(100, 5)] }],
    };
    expect(gymXpForWorkout(warmupOnly, []).workingSets).toBe(1);
  });

  it("adds a one-time PR bonus against prior history", () => {
    const prior: GymXpInput[] = [{ exercises: [{ exerciseId: "bench", sets: [set(100, 5)] }] }];
    const heavier: GymXpInput = { exercises: [{ exerciseId: "bench", sets: [set(110, 5)] }] };
    const result = gymXpForWorkout(heavier, prior);
    expect(result).toMatchObject({ xp: 60, pr: true });
    const lighter: GymXpInput = { exercises: [{ exerciseId: "bench", sets: [set(95, 5)] }] };
    expect(gymXpForWorkout(lighter, prior)).toMatchObject({ xp: 45, pr: false });
    const firstEver: GymXpInput = { exercises: [{ exerciseId: "row", sets: [set(120, 5)] }] };
    expect(gymXpForWorkout(firstEver, prior).pr).toBe(false);
  });
});
