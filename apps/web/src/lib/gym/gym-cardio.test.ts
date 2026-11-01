import { describe, expect, it } from "vitest";
import {
  EXERCISE_LIBRARY,
  createGymSet,
  createWorkoutExercise,
  createWorkoutFromRoutine,
  exerciseRecords,
  isCardioExerciseDefinition,
  isCardioWorkoutExercise,
  mergeGymStates,
  workoutCardioSummary,
  workoutVolume,
  type ActiveGymWorkout,
  type GymSet,
  type GymState,
  type GymRoutine,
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

  it("keeps recovered cardio intervals editable after their custom definition disappears", () => {
    const missingCardio = {
      ...workout().exercises[0], exerciseId: "deleted-custom-cardio",
      sets: [{ ...cardioSet("recovered", 75, 0.2), completed: false }],
    };
    const missingStrength = {
      ...missingCardio, exerciseId: "deleted-custom-strength",
      sets: [{ ...cardioSet("strength", 75, 0.2), cardio: undefined, reps: 8 }],
    };
    const bench = EXERCISE_LIBRARY.find((exercise) => exercise.id === "bench-press");
    const treadmill = EXERCISE_LIBRARY.find((exercise) => exercise.id === "treadmill");

    expect(isCardioWorkoutExercise(missingCardio)).toBe(true);
    expect(isCardioWorkoutExercise(missingStrength)).toBe(false);
    expect(isCardioWorkoutExercise(missingCardio, bench)).toBe(false);
    expect(isCardioWorkoutExercise(missingStrength, treadmill)).toBe(true);
    // Previous can restore the only cardio metrics, changing the visible/focused editor.
    expect(isCardioWorkoutExercise({ ...missingStrength, sets: [{ ...missingStrength.sets[0],
      cardio: cardioSet("previous", 75, 0.2).cardio }] })).toBe(true);
    // A cleared duration still leaves the interval schema needed to render its editor.
    expect(isCardioWorkoutExercise({ ...missingCardio, sets: [{ ...missingCardio.sets[0],
      cardio: { durationSeconds: null, distanceKm: null } }] })).toBe(true);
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

  it("prefills cardio intervals from older completed sessions instead of unfinished recent intervals", () => {
    const older = { ...workout(), id: "older", routineId: "cardio", endedAt: "2026-10-30T13:00:00.000Z" };
    const unfinished = { ...workout(), id: "recent", routineId: "cardio", endedAt: "2026-10-31T13:00:00.000Z",
      exercises: workout().exercises.map((exercise) => ({ ...exercise,
        sets: exercise.sets.map((set) => ({ ...set, completed: false,
          cardio: { ...set.cardio!, durationSeconds: 3_600 } })) })) };
    const routine: GymRoutine = { id: "cardio", name: "Cardio", exerciseIds: ["treadmill"], restSeconds: 90 };
    const state: GymState = { version: 1, unit: "lb", routines: [routine], customExercises: [],
      activeWorkout: null, history: [unfinished, older], bodyweight: [], location: null };

    const next = createWorkoutFromRoutine(routine, state, unfinished);
    expect(next.exercises[0].sets.map((set) => set.cardio?.durationSeconds)).toEqual([900, 600]);
    expect(next.exercises[0].sets.every((set) => !set.completed)).toBe(true);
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

  it("preserves conflicting edits to the same routine as independent, idempotent copies", () => {
    const server = make("Server", "session", 100);
    const original: GymRoutine = { id: "plan", name: "Push", exerciseIds: ["bench-press"], restSeconds: 90 };
    const edited: GymRoutine = { ...original, name: "My Push", exerciseIds: ["bench-press", "squats"] };
    server.routines = [original];
    const device = { ...make("Device", "different", 100), routines: [edited] };
    const combined = mergeGymStates(server, device);
    expect(combined.routines).toHaveLength(2);
    expect(combined.routines[0]).toEqual(original);
    expect(combined.routines[1]).toMatchObject({ name: "My Push (device copy)", exerciseIds: edited.exerciseIds });
    expect(combined.routines[1].id).not.toBe(original.id);
    expect(mergeGymStates(combined, device).routines).toHaveLength(2);
    expect(device.routines).toEqual([edited]);
  });

  it("keeps both conflicting active sessions as unfinished recoverable drafts", () => {
    const server = make("Cloud", "cloud", 100);
    const device = make("Local", "local", 105);
    server.activeWorkout = { ...workout(), id: "active", name: "Cloud active" };
    device.activeWorkout = { ...workout(), id: "active", name: "Local active" };
    const combined = mergeGymStates(server, device);
    expect(combined.activeWorkout?.name).toBe("Cloud active");
    expect(combined.recoveredActiveWorkouts).toHaveLength(1);
    expect(combined.recoveredActiveWorkouts?.[0].name).toBe("Local active (device recovery)");
    expect(combined.recoveredActiveWorkouts?.[0].id).not.toBe("active");
    expect(mergeGymStates(combined, device).recoveredActiveWorkouts).toHaveLength(1);
    expect(combined.history.every((entry) => entry.name !== "Local active")).toBe(true);
  });

  it("retains distinct unfinished sessions and existing recovered drafts", () => {
    const server = make("Server", "session", 100);
    const device = make("Device", "different", 105);
    server.activeWorkout = { ...workout(), id: "cloud-session" };
    device.activeWorkout = { ...workout(), id: "phone-session" };
    device.recoveredActiveWorkouts = [{ ...workout(), id: "earlier-recovery" }];
    const merged = mergeGymStates(server, device);
    expect(merged.activeWorkout?.id).toBe("cloud-session");
    expect(merged.recoveredActiveWorkouts?.map((draft) => draft.id))
      .toEqual(["earlier-recovery", "phone-session"]);
    expect(mergeGymStates(merged, device).recoveredActiveWorkouts).toHaveLength(2);
  });

  it("converts device weights, bodyweight and unfinished drafts to the cloud unit", () => {
    const server = make("Cloud", "cloud", 100);
    const device = make("Phone", "phone", 100);
    server.unit = "kg";
    device.unit = "lb";
    device.bodyweight = [{ id: "bw", date: "2026-10-17", weight: 200 }];
    device.activeWorkout = { ...workout(), exercises: [{
      id: "strength", exerciseId: "bench-press", name: "Bench", notes: "",
      sets: [{ id: "s", weight: 100, reps: 8, rpe: null, completed: false }],
    }] };
    device.recoveredActiveWorkouts = [{ ...device.activeWorkout, id: "draft" }];
    const merged = mergeGymStates(server, device);
    expect(merged.unit).toBe("kg");
    expect(merged.history.find((entry) => entry.id === "phone")?.exercises[0].sets[0].weight).toBe(45.4);
    expect(merged.bodyweight).toMatchObject([{ weight: 90.7 }]);
    expect(merged.activeWorkout?.exercises[0].sets[0].weight).toBe(45.4);
    expect(merged.recoveredActiveWorkouts?.[0].exercises[0].sets[0].weight).toBe(45.4);
    expect(device.history[0].exercises[0].sets[0].weight).toBe(100);
  });
});
