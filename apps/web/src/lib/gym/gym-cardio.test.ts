import { describe, expect, it } from "vitest";
import {
  EXERCISE_LIBRARY,
  createGymSet,
  createWorkoutExercise,
  isCardioExerciseDefinition,
  workoutCardioSummary,
  workoutVolume,
  type ActiveGymWorkout,
  type GymSet,
} from "./gym-model";

function cardioSet(id: string, durationSeconds: number, distanceKm: number, calories?: number): GymSet {
  return {
    id,
    weight: null,
    reps: null,
    rpe: null,
    completed: true,
    type: "working",
    cardio: {
      durationSeconds,
      distanceKm,
      inclinePercent: 8,
      calories: calories ?? null,
    },
  };
}

function workout(): ActiveGymWorkout {
  return {
    id: "workout-1",
    name: "Cardio",
    startedAt: "2026-08-18T12:00:00.000Z",
    notes: "",
    restSeconds: 90,
    exercises: [{
      id: "exercise-1",
      exerciseId: "treadmill",
      name: "Treadmill",
      notes: "",
      sets: [
        cardioSet("set-1", 900, 1.5, 120),
        cardioSet("set-2", 600, 0.9, 75),
      ],
    }],
  };
}

describe("Gym cardio model", () => {
  it("recognizes cardio definitions without hard-coding one machine id", () => {
    const treadmill = EXERCISE_LIBRARY.find((exercise) => exercise.id === "treadmill");
    const stairs = EXERCISE_LIBRARY.find((exercise) => exercise.id === "stair-climber");
    const bench = EXERCISE_LIBRARY.find((exercise) => exercise.id === "smith-bench");
    expect(treadmill && isCardioExerciseDefinition(treadmill)).toBe(true);
    expect(stairs && isCardioExerciseDefinition(stairs)).toBe(true);
    expect(bench && isCardioExerciseDefinition(bench)).toBe(false);
  });

  it("summarizes completed cardio intervals separately from strength volume", () => {
    const session = workout();
    expect(workoutCardioSummary(session)).toEqual({
      completedIntervals: 2,
      durationSeconds: 1_500,
      distanceKm: 2.4,
      calories: 195,
    });
    expect(workoutVolume(session)).toBe(0);
  });

  it("ignores incomplete cardio intervals", () => {
    const session = workout();
    session.exercises[0].sets[1].completed = false;
    expect(workoutCardioSummary(session)).toMatchObject({
      completedIntervals: 1,
      durationSeconds: 900,
      distanceKm: 1.5,
      calories: 120,
    });
  });

  it("carries the previous cardio target into the next interval", () => {
    const previous = cardioSet("previous", 1_200, 2.1, 150);
    const next = createGymSet(previous);
    expect(next.cardio).toEqual(previous.cardio);
    expect(next.cardio).not.toBe(previous.cardio);
    expect(next.completed).toBe(false);
  });

  it("carries previous cardio metrics into the next workout exercise", () => {
    const treadmill = EXERCISE_LIBRARY.find((exercise) => exercise.id === "treadmill");
    expect(treadmill).toBeTruthy();
    const exercise = createWorkoutExercise(treadmill!, {
      id: "old-exercise",
      exerciseId: "treadmill",
      name: "Treadmill",
      notes: "Keep incline steady",
      sets: [cardioSet("old-set", 1_800, 3.2, 220)],
    });
    expect(exercise.sets[0]?.cardio).toMatchObject({
      durationSeconds: 1_800,
      distanceKm: 3.2,
      inclinePercent: 8,
      calories: 220,
    });
    expect(exercise.notes).toBe("Keep incline steady");
  });
});
