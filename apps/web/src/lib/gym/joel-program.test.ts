import { describe, expect, it } from "vitest";
import {
  EXERCISE_LIBRARY,
  JOEL_PROGRAM,
  copyGymRoutines,
  createWorkoutFromRoutine,
  defaultGymStateForProfile,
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
});
