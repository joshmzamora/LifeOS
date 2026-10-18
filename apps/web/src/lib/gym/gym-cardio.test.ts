import { describe, expect, it } from "vitest";
import {
  EXERCISE_LIBRARY,
  createGymSet,
  createWorkoutExercise,
  createWorkoutFromRoutine,
  exerciseRecords,
  isCardioExerciseDefinition,
  mergeGymStates,
  workoutCardioSummary,
  workoutVolume,
  type ActiveGymWorkout,
  type GymSet,
  type GymState,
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

  it("rebuilds previous interval counts without marking the new workout complete", () => {
    const prior = { ...workout(), endedAt: "2026-08-18T13:00:00.000Z" };
    const routine = { id: "cardio", name: "Cardio", exerciseIds: ["treadmill"], restSeconds: 90 };
    const state: GymState = {
      version: 1, unit: "lb", routines: [routine], customExercises: [],
      activeWorkout: null, history: [prior], bodyweight: [], location: null,
    };
    const next = createWorkoutFromRoutine(routine, state, prior);
    expect(next.exercises[0]?.sets).toHaveLength(2);
    expect(next.exercises[0]?.sets.map((set) => set.completed)).toEqual([false, false]);
    expect(next.exercises[0]?.sets[1]?.cardio?.durationSeconds).toBe(600);
    expect(next.exercises[0]?.sets[0]?.id).not.toBe(prior.exercises[0]?.sets[0]?.id);
  });

  it("excludes cardio intervals from weighted personal-record counts", () => {
    const prior = { ...workout(), endedAt: "2026-08-18T13:00:00.000Z" };
    expect(exerciseRecords([prior])).toEqual([]);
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

describe("Gym session recovery", () => {
  const make = (name: string, id: string, weight: number): GymState => ({
    version: 1, unit: "lb",
    routines: [], customExercises: [], bodyweight: [], location: null, activeWorkout: null,
    history: [{ ...workout(), id, name, endedAt: "2026-10-17T15:00:00.000Z",
      exercises: [{ id: "exercise-1", exerciseId: "smith-bench", name: "Bench", notes: "",
        sets: [{ id: "set", type: "working", weight, reps: 8, rpe: null, completed: true }] }],
    }],
  });
  it("preserves both snapshots without duplicate recovered sessions on a second merge", () => {
    const server = make("Joel workout", "same", 100);
    const device = make("Joel workout", "same", 105);
    const combined = mergeGymStates(server, device);
    expect(combined.history).toHaveLength(2);
    expect(combined.history.some((w) => w.name.includes("device copy"))).toBe(true);
    expect(mergeGymStates(combined, device).history).toHaveLength(2);
  });
  it("adds genuinely missing sessions without replacing existing history", () => {
    const combined = mergeGymStates(make("New", "new", 105), make("Old", "old", 95));
    expect(combined.history.map((w) => w.id)).toEqual(["new", "old"]);
    expect(combined.routines).toEqual([]);
  });
});
