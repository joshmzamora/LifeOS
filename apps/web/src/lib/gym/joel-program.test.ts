import { describe, expect, it, vi } from "vitest";
import {
  EXERCISE_LIBRARY,
  JOEL_PROGRAM,
  copyGymRoutines,
  createWorkoutFromRoutine,
  defaultGymStateForProfile,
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
