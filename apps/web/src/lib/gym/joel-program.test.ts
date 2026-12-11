import { describe, expect, it, vi } from "vitest";
import { recommendNextGymRoutine } from "./gym-intelligence";
import {
  currentGymSplit,
  gymRotation,
  selectGymSplit,
  EXERCISE_LIBRARY,
  JOEL_PROGRAM,
  copyGymRoutines,
  createWorkoutFromRoutine,
  createWorkoutExercise,
  defaultGymStateForProfile,
  latestExercisePerformance,
  loadGymState,
} from "./gym-model";

describe("Joel's shareable Push/Pull/Legs program", () => {
  it("matches the sheet exactly, in order, including prescribed sets and rep ranges", () => {
    const expected = [
      ["Push", [
        ["Bench Press", 3, 5, 7], ["Seated Dumbbell Shoulder Press", 3, 6, 8],
        ["Incline Dumbbell Press", 3, 8, 10], ["Side Lateral Raises", 2, 10, 12],
        ["Triceps Pressdowns", 2, 8, 10], ["Overhead Triceps Extension", 2, 8, 10],
      ]],
      ["Pull", [
        ["Bent-over Row", 3, 5, 7], ["Pull Ups", 3, 6, 8],
        ["Barbell Shrugs", 3, 8, 10], ["Face Pulls", 2, 10, 12],
        ["Barbell Curl", 2, 8, 10], ["Dumbbell Hammer Curl", 2, 8, 10],
      ]],
      ["Legs/Abs", [
        ["Squats", 3, 6, 8], ["Romanian Deadlifts", 2, 8, 10],
        ["Leg Press", 2, 10, 12], ["Leg Curl", 2, 10, 12],
        ["Calf Raise", 4, 8, 10], ["Hanging Leg Raise", 2, 10, 15],
      ]],
    ];
    const library = new Map(EXERCISE_LIBRARY.map((exercise) => [exercise.id, exercise.name]));
    expect(JOEL_PROGRAM.map((routine) => [
      routine.name,
      routine.exerciseIds.map((id) => [
        library.get(id), routine.targets?.[id]?.sets,
        routine.targets?.[id]?.minReps, routine.targets?.[id]?.maxReps,
      ]),
    ])).toEqual(expected);
  });

  it("seeds new Joel profiles but does not change Josh's default routines", () => {
    const joel = defaultGymStateForProfile("joel");
    const josh = defaultGymStateForProfile("josh");
    expect(joel.routines.map((routine) => routine.name)).toEqual(["Push", "Pull", "Legs/Abs"]);
    expect(josh.routines.map((routine) => routine.name)).toEqual(["Upper A", "Lower A", "Upper B", "Lower B"]);
    joel.routines[0].targets!["bench-press"].sets = 1;
    expect(JOEL_PROGRAM[0].targets?.["bench-press"].sets).toBe(3);
  });

  it.each(["josh", "joel", "arav"] as const)("preserves %s's sessions, edits and other routines when switching splits", profile => {
    const state = defaultGymStateForProfile(profile);
    const [custom] = copyGymRoutines([state.routines[0]]);
    state.routines.push(custom);
    expect(currentGymSplit(state)).toBe("all");
    const ppl = selectGymSplit(state, "ppl");
    expect(gymRotation(ppl)).toEqual(JOEL_PROGRAM);
    const push = gymRotation(ppl)[0];
    const workout = createWorkoutFromRoutine(push, ppl);
    ppl.history = [{ ...workout, endedAt: "2026-06-14T12:00:00Z" }];
    push.targets!["bench-press"].sets = 4;
    const upper = selectGymSplit(ppl, "upper-lower");
    expect(gymRotation(upper).map(day => day.name)).toEqual(["Upper A", "Lower A", "Upper B", "Lower B"]);
    upper.activeWorkout = createWorkoutFromRoutine(gymRotation(upper)[0], upper);
    const again = selectGymSplit(upper, "ppl");
    expect(again.activeWorkout).toBe(upper.activeWorkout);
    expect(again.history).toEqual(ppl.history);
    expect(recommendNextGymRoutine(again)?.routineName).toBe("Pull");
    expect(gymRotation(again)[0].targets!["bench-press"].sets).toBe(4);
    expect(JOEL_PROGRAM[0].targets!["bench-press"].sets).toBe(3);
    expect(gymRotation(selectGymSplit(again, "all"))).toHaveLength(8);
    expect(again.routines).toContain(custom);
    expect(selectGymSplit(again, "ppl")).toBe(again);
  });

  it("copies independent routines and builds a workout with prescribed working sets", () => {
    const copied = copyGymRoutines(JOEL_PROGRAM);
    expect(copied).toHaveLength(3);
    expect(copied[0].id).not.toBe(JOEL_PROGRAM[0].id);
    expect(copied[0].exerciseIds).toEqual(JOEL_PROGRAM[0].exerciseIds);
    copied[0].targets!["bench-press"].sets = 4;
    copied[0].exerciseIds.pop();
    expect(JOEL_PROGRAM[0].targets?.["bench-press"].sets).toBe(3);
    expect(JOEL_PROGRAM[0].exerciseIds).toHaveLength(6);

    const workout = createWorkoutFromRoutine(JOEL_PROGRAM[0], defaultGymStateForProfile("josh"));
    expect(workout.exercises.map((exercise) => [
      exercise.name, exercise.sets.length, exercise.targetReps?.min, exercise.targetReps?.max,
    ])).toEqual([
      ["Bench Press", 3, 5, 7], ["Seated Dumbbell Shoulder Press", 3, 6, 8],
      ["Incline Dumbbell Press", 3, 8, 10], ["Side Lateral Raises", 2, 10, 12],
      ["Triceps Pressdowns", 2, 8, 10], ["Overhead Triceps Extension", 2, 8, 10],
    ]);
    expect(workout.exercises.every((exercise) => exercise.sets.every((set) => !set.completed))).toBe(true);
  });
  it("starts prescribed working sets even when the previous session had warmups and drop sets", () => {
    const state = defaultGymStateForProfile("joel");
    const previous = createWorkoutFromRoutine(JOEL_PROGRAM[0], state);
    const bench = previous.exercises[0];
    bench.sets = [
      { ...bench.sets[0], type: "warmup", weight: 45, reps: 12, completed: true },
      { ...bench.sets[1], type: "working", weight: 135, reps: 6, completed: true },
      { ...bench.sets[2], type: "drop", weight: 95, reps: 10, completed: true },
    ];
    const logged = { ...previous, endedAt: new Date().toISOString() };
    const resumed = createWorkoutFromRoutine(JOEL_PROGRAM[0], state, logged);
    expect(resumed.exercises[0].sets).toHaveLength(3);
    expect(resumed.exercises[0].sets.map((set) => set.type)).toEqual(["working", "working", "working"]);
    expect(resumed.exercises[0].sets.map((set) => set.weight)).toEqual([135, 135, 135]);
    expect(resumed.exercises[0].targetReps).toEqual({ min: 5, max: 7 });
    expect(resumed.exercises[0].sets.every((set) => !set.completed)).toBe(true);
  });

  it("prefills each prescribed exercise from its latest completed working sets, not unfinished drafts", () => {
    const state = defaultGymStateForProfile("joel");
    const older = createWorkoutFromRoutine(JOEL_PROGRAM[0], state);
    older.exercises[0].sets[0] = { ...older.exercises[0].sets[0], weight: 135, reps: 6, completed: true };
    older.exercises[1].sets[0] = { ...older.exercises[1].sets[0], weight: 55, reps: 8, completed: true };
    const newest = createWorkoutFromRoutine(JOEL_PROGRAM[0], state);
    newest.exercises[0].sets[0] = { ...newest.exercises[0].sets[0], weight: 185, reps: 5, completed: true };
    newest.exercises[0].sets[1] = { ...newest.exercises[0].sets[1], weight: 225, reps: 2, completed: false };
    newest.exercises[1].sets[0] = { ...newest.exercises[1].sets[0], weight: 70, reps: 5, completed: false };
    newest.exercises[1].sets[1] = { ...newest.exercises[1].sets[1], type: "warmup", weight: 25, reps: 12, completed: true };
    state.history = [
      { ...newest, endedAt: "2026-10-31T12:00:00.000Z" },
      { ...older, endedAt: "2026-10-30T12:00:00.000Z" },
    ];

    const next = createWorkoutFromRoutine(JOEL_PROGRAM[0], state, state.history[0]);
    expect(next.exercises[0].sets.map((set) => set.weight)).toEqual([185, 185, 185]);
    expect(next.exercises[1].sets.map((set) => set.weight)).toEqual([55, 55, 55]);
    expect(next.exercises[0].sets.every((set) => !set.completed)).toBe(true);
    expect(next.exercises[1].targetReps).toEqual({ min: 6, max: 8 });
  });

  it("does not prefill unfinished measurements when no completed performance exists", () => {
    const state = defaultGymStateForProfile("joel");
    const previous = createWorkoutFromRoutine(JOEL_PROGRAM[0], state);
    previous.exercises[0].sets[0] = { ...previous.exercises[0].sets[0], weight: 315, reps: 2 };
    const log = { ...previous, endedAt: "2026-10-31T12:00:00.000Z" };
    state.history = [log];
    const next = createWorkoutFromRoutine(JOEL_PROGRAM[0], state, log);
    expect(next.exercises[0].sets).toHaveLength(3);
    expect(next.exercises[0].sets.every((set) => set.weight === null && set.reps === null)).toBe(true);

    const bench = EXERCISE_LIBRARY.find((exercise) => exercise.id === "bench-press")!;
    expect(createWorkoutExercise(bench, previous.exercises[0]).sets).toHaveLength(1);
    expect(createWorkoutExercise(bench, previous.exercises[0]).sets[0].weight).toBeNull();
    expect(latestExercisePerformance(state.history, "bench-press")).toBeUndefined();
  });

  it("uses older completed exercise performance when adding an exercise to a session", () => {
    const state = defaultGymStateForProfile("joel");
    const previous = createWorkoutFromRoutine(JOEL_PROGRAM[0], state);
    const older = createWorkoutFromRoutine(JOEL_PROGRAM[0], state);
    previous.exercises[0].sets[0] = { ...previous.exercises[0].sets[0], weight: 225, reps: 3 };
    older.exercises[0].sets[0] = { ...older.exercises[0].sets[0], weight: 155, reps: 6, completed: true };
    state.history = [
      { ...previous, endedAt: "2026-10-31T12:00:00.000Z" },
      { ...older, endedAt: "2026-10-30T12:00:00.000Z" },
    ];
    const source = latestExercisePerformance(state.history, "bench-press");
    expect(source?.sets[0].weight).toBe(155);
    const next = createWorkoutExercise(EXERCISE_LIBRARY.find((item) => item.id === "bench-press")!, source);
    expect(next.sets[0]).toMatchObject({ weight: 155, reps: 6, completed: false });
  });

  it("upgrades only untouched existing Joel defaults and never drops workout history", () => {
    const loadStored = (saved: ReturnType<typeof defaultGymStateForProfile>) => {
      const entries = new Map<string, string>([
        ["lifeos.personal-profile.v1", "joel"],
        ["lifeos.profile-state.joel.v1:lifeos.gym.v1", JSON.stringify(saved)],
      ]);
      const storage = {
        get length() { return entries.size; },
        key(index: number) { return [...entries.keys()][index] ?? null; },
        getItem(key: string) { return entries.get(key) ?? null; },
        setItem(key: string, value: string) { entries.set(key, value); },
        removeItem(key: string) { entries.delete(key); },
        clear() { entries.clear(); },
      };
      vi.stubGlobal("window", { localStorage: storage });
      return loadGymState();
    };
    try {
      const original = defaultGymStateForProfile("josh");
      expect(loadStored(original).routines.map((routine) => routine.name))
        .toEqual(["Push", "Pull", "Legs/Abs"]);

      const withHistory = defaultGymStateForProfile("josh");
      withHistory.history.push({
        id: "saved-session", name: "Original logged workout",
        startedAt: "2026-10-01T10:00:00.000Z", endedAt: "2026-10-01T11:00:00.000Z",
        notes: "", restSeconds: 90, exercises: [],
      });
      const restored = loadStored(withHistory);
      expect(restored.routines.map((routine) => routine.name))
        .toEqual(["Upper A", "Lower A", "Upper B", "Lower B"]);
      expect(restored.history).toEqual(withHistory.history);

      const edited = defaultGymStateForProfile("josh");
      edited.routines[0].name = "Custom upper";
      expect(loadStored(edited).routines[0].name).toBe("Custom upper");
    } finally {
      vi.unstubAllGlobals();
    }
  });

});
