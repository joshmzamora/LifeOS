import { describe, expect, it } from "vitest";
import { addsToGym, completedSetCount, defaultGymStateForProfile, gymStateInUnit, mergeGymStates, mergeLateGymEdits, rejoinGymStates, resumeGymDraft, withoutLoggedSets, type ActiveGymWorkout, type GymSet, type GymState } from "./gym-model";
import { finishLog, recordFinishedWorkout } from "./gym-surface-helpers";

const set = (id: string, completed: boolean, weight = 100): GymSet => ({ id, weight, reps: 5, rpe: null, completed, type: "working" });
const workout = (logged: number[], patch: Partial<ActiveGymWorkout> = {}, weight = 100): ActiveGymWorkout => ({
  id: "w1", name: "Push", startedAt: "2026-11-02T15:00:00.000Z", notes: "", restSeconds: 90,
  exercises: [{ id: "bench", exerciseId: "bench-press", name: "Bench Press", notes: "", sets: [0, 1, 2, 3].map((index) => set(`s${index}`, logged.includes(index), weight)) }], ...patch,
});
const state = (patch: Partial<GymState>): GymState => ({ ...defaultGymStateForProfile("josh"), ...patch });
const open = (activeWorkout: ActiveGymWorkout) => state({ activeWorkout });
const logged = (merged: Pick<ActiveGymWorkout, "exercises"> | null) => merged?.exercises.flatMap((exercise) => exercise.sets).filter((item) => item.completed).map((item) => item.id) ?? [];

describe("merging two copies of the open workout", () => {
  it.each([[[0], [0, 1, 2]], [[0, 1, 2], [0]]])("keeps the fuller copy open without a draft (cloud %j, phone %j)", (cloud, phone) => {
    const merged = mergeGymStates(open(workout(cloud)), open(workout(phone)));
    expect(logged(merged.activeWorkout)).toEqual(["s0", "s1", "s2"]);
    expect(merged.recoveredActiveWorkouts ?? []).toEqual([]);
    expect(mergeGymStates(merged, open(workout(phone)))).toEqual(merged);
  });

  it("joins different sets and exercises logged on each phone, once each", () => {
    const phone = workout([0, 2]);
    phone.exercises.push({ id: "row", exerciseId: "bent-over-row", name: "Row", notes: "", sets: [set("r0", true), set("r1", false)] });
    const merged = mergeGymStates(open(workout([0, 1])), open(phone));
    expect(logged(merged.activeWorkout).sort()).toEqual(["r0", "s0", "s1", "s2"]);
    expect(merged.activeWorkout!.exercises.flatMap((exercise) => exercise.sets)).toHaveLength(6);
    expect(merged.recoveredActiveWorkouts ?? []).toEqual([]);
  });

  it.each([
    ["the same set with another weight", workout([0], {}, 105)],
    ["another name", workout([0], { name: "Chest" })],
    ["other notes", workout([0], { notes: "Left shoulder hurt" })],
  ])("keeps the other copy as a draft when it has %s", (_name, phone) => {
    const cloud = workout([0, 1], { notes: "Slow reps" });
    for (const [first, second] of [[cloud, phone], [phone, cloud]]) {
      const merged = mergeGymStates(open(first), open(second));
      expect(logged(merged.activeWorkout)).toEqual(["s0", "s1"]);
      expect(merged.recoveredActiveWorkouts).toHaveLength(1);
      expect(merged.recoveredActiveWorkouts![0].exercises).toEqual(phone.exercises);
      expect(mergeGymStates(merged, open(second)).recoveredActiveWorkouts).toHaveLength(1);
    }
  });

  it("takes notes typed further on one phone", () => {
    const merged = mergeGymStates(open(workout([0], { notes: "Slow" })), open(workout([0], { notes: "Slow reps" })));
    expect(merged.activeWorkout!.notes).toBe("Slow reps");
    expect(merged.recoveredActiveWorkouts ?? []).toEqual([]);
  });

  it("compares sets in the same unit", () => {
    const merged = mergeGymStates(gymStateInUnit(open(workout([0, 1], {}, 135)), "kg"), open(workout([0, 1, 2], {}, 135)));
    expect(logged(merged.activeWorkout)).toEqual(["s0", "s1", "s2"]);
    expect(merged.activeWorkout!.exercises[0].sets[0].weight).toBe(61.2);
    expect(merged.recoveredActiveWorkouts ?? []).toEqual([]);
  });

  it("joins the two logs when both phones finished it", () => {
    const merged = mergeGymStates(state({ history: [finishLog(workout([0, 1]))] }), state({ history: [finishLog(workout([0, 2]))] }));
    expect(merged.history).toHaveLength(1);
    expect(logged(merged.history[0])).toEqual(["s0", "s1", "s2"]);
  });

  it("keeps only the latest draft of a session that goes on after a merge", () => {
    const cloud = state({ history: [finishLog(workout([0]))] });
    const merged = mergeGymStates(mergeGymStates(cloud, open(workout([0, 1]))), open(workout([0, 1, 2])));
    expect(merged.recoveredActiveWorkouts!.map(logged)).toEqual([["s0", "s1", "s2"]]);
  });
});

describe("edits made while a merge was on its way", () => {
  const before = open(workout([0]));
  it("adds a new set without a draft, and keeps a removal", () => {
    const merged = mergeGymStates(open(workout([1])), before);
    const more = mergeLateGymEdits(merged, before, open(workout([0, 2])));
    expect(logged(more.activeWorkout)).toEqual(["s0", "s1", "s2"]);
    expect(more.recoveredActiveWorkouts ?? []).toEqual([]);
    expect(logged(mergeLateGymEdits(merged, before, open(workout([]))).activeWorkout)).toEqual(["s1"]);
  });
  it("keeps the cloud's version of a set that was edited meanwhile", () => {
    const merged = mergeGymStates(open(workout([0, 1], {}, 105)), before);
    const late = mergeLateGymEdits(merged, before, open(workout([0], {}, 110)));
    const weights = [late.activeWorkout!, ...late.recoveredActiveWorkouts!].map((item) => item.exercises[0].sets[0].weight);
    expect(weights).toEqual(expect.arrayContaining([105, 110]));
  });
});

describe("finishing both a workout and the draft kept of it", () => {
  const finishOpen = (gym: GymState) => recordFinishedWorkout(gym, withoutLoggedSets(finishLog(gym.activeWorkout!), gym.history));
  const phone = workout([0, 1]);
  phone.exercises[0].sets[1] = set("s1", true, 95);
  const merged = mergeGymStates(open(workout([0, 1, 2])), open(phone));
  const draftId = merged.recoveredActiveWorkouts![0].id;

  it("logs shared sets once and keeps both versions of the one that differs", () => {
    const once = finishOpen(merged);
    const twice = finishOpen(resumeGymDraft(once, draftId));
    expect(twice.history.map(logged)).toEqual([["s1"], ["s0", "s1", "s2"]]);
    expect(twice.history.map((log) => log.exercises[0].sets.find(({ id }) => id === "s1")!.weight)).toEqual([95, 100]);
    // Another phone that still lists the draft doesn't bring it back.
    expect(mergeGymStates(twice, once)).toMatchObject({ recoveredActiveWorkouts: [] });
    expect(mergeGymStates(once, twice)).toMatchObject({ recoveredActiveWorkouts: [] });
  });

  it("works the other way round, and leaves unrelated workouts alone", () => {
    const draftFirst = finishOpen(resumeGymDraft({ ...merged, activeWorkout: null }, draftId));
    expect(logged(withoutLoggedSets(finishLog(merged.activeWorkout!), draftFirst.history))).toEqual(["s1", "s2"]);
    const other = finishLog(workout([0], { id: "w2" }));
    expect(withoutLoggedSets(other, draftFirst.history)).toBe(other);
  });
});

describe("a Gym that began empty on this phone", () => {
  const edited = { ...defaultGymStateForProfile("josh").routines[0], name: "My upper day" };
  const known = state({ routines: [edited], history: [{ ...finishLog(workout([0], { id: "old" })), endedAt: "2026-10-01T10:00:00Z" }] });

  it("gets the lost copy back under the workout on screen, without copies of the default routines", () => {
    const joined = rejoinGymStates({ ...known, activeWorkout: workout([0, 1], { id: "earlier" }) }, open(workout([0])));
    expect(joined.history.map((log) => log.id)).toEqual(["old"]);
    expect(joined.activeWorkout!.id).toBe("w1");
    expect(joined.recoveredActiveWorkouts!.map((draft) => [draft.id, completedSetCount(draft)])).toEqual([["earlier", 2]]);
    expect(joined.routines).toEqual([edited]);
  });

  it("only counts as a change when it holds something the cloud lacks", () => {
    expect(addsToGym(known, state({}))).toBe(false);
    expect(addsToGym(known, { ...known, history: [] })).toBe(false);
    expect(addsToGym(known, open(workout([0])))).toBe(true);
    expect(addsToGym(known, state({ history: [finishLog(workout([0]))] }))).toBe(true);
  });

  it("never makes a device copy of an untouched default routine", () => {
    expect(mergeGymStates(known, state({})).routines.filter((routine) => routine.id !== edited.id && routine.name.includes("device copy"))).toEqual([]);
  });
});
