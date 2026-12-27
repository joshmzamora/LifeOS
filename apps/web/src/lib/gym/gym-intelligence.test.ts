import { describe, expect, it } from "vitest";
import { exerciseStrengthTrend, type GymState, type GymWorkoutLog } from "./gym-model";
import { cardioTrainingLoad, nextGymRoutineId, recommendNextGymRoutine } from "./gym-intelligence";

function workout(patch: Partial<GymWorkoutLog> & Pick<GymWorkoutLog, "id" | "endedAt">): GymWorkoutLog {
  const { id, endedAt, ...rest } = patch;
  return {
    id,
    name: patch.name ?? "Workout",
    startedAt: patch.startedAt ?? new Date(Date.parse(endedAt) - 60 * 60_000).toISOString(),
    endedAt,
    notes: "",
    restSeconds: 90,
    exercises: [],
    ...rest,
  };
}

function state(history: GymWorkoutLog[] = []): GymState {
  return {
    version: 1,
    unit: "lb",
    routines: [
      { id: "upper-a", name: "Upper A", exerciseIds: ["bench", "row"], restSeconds: 90 },
      { id: "lower-a", name: "Lower A", exerciseIds: ["squat", "curl"], restSeconds: 90 },
    ],
    customExercises: [],
    activeWorkout: null,
    history,
    bodyweight: [],
    location: null,
  };
}

describe("recommendNextGymRoutine", () => {
  it("uses date order for recovery and the five latest matching sessions, not array order", () => {
    const history = [
      workout({ id: "old", routineId: "lower-a", endedAt: "2026-08-01T12:00:00Z", startedAt: "2026-08-01T09:00:00Z" }),
      ...[40, 50, 60, 70, 80].map((minutes, i) => {
        const end = new Date(Date.UTC(2026, 7, i + 2, 12));
        return workout({ id: "lower-" + i, routineId: "lower-a", endedAt: end.toISOString(), startedAt: new Date(end.getTime() - minutes * 60000).toISOString() });
      }).reverse(),
      workout({ id: "latest", routineId: "upper-a", endedAt: "2026-08-17T12:00:00Z" }),
    ];
    expect(recommendNextGymRoutine(state(history), new Date("2026-08-18T12:00:00Z"))).toMatchObject({
      routineId: "lower-a", estimatedMinutes: 60, recoveryHours: 24,
    });
  });
  it("rotates to the routine after the most recent completed routine", () => {
    const result = recommendNextGymRoutine(
      state([workout({ id: "w1", routineId: "upper-a", endedAt: "2026-08-17T12:00:00.000Z" })]),
      new Date("2026-08-18T12:00:00.000Z"),
    );
    expect(result?.routineId).toBe("lower-a");
    expect(result?.ready).toBe(true);
  });

  it("does not recommend training through the configured recovery window", () => {
    const result = recommendNextGymRoutine(
      state([workout({ id: "w1", routineId: "upper-a", endedAt: "2026-08-18T06:00:00.000Z" })]),
      new Date("2026-08-18T12:00:00.000Z"),
      20,
    );
    expect(result?.ready).toBe(false);
    expect(result?.reason).toContain("Recovery first");
  });
});

describe("cardioTrainingLoad", () => {
  it("captures duration plus incline and distance without pretending cardio uses reps", () => {
    expect(cardioTrainingLoad({
      exerciseId: "treadmill",
      durationMinutes: 30,
      distanceKm: 4,
      inclinePercent: 5,
    })).toBeGreaterThan(30);
  });

  it("ignores non-finite persisted metrics instead of returning an invalid load", () => {
    expect(cardioTrainingLoad({
      exerciseId: "treadmill",
      durationMinutes: Number.NaN,
      distanceKm: Number.POSITIVE_INFINITY,
      inclinePercent: Number.NaN,
      level: Number.POSITIVE_INFINITY,
    })).toBe(0);

    expect(cardioTrainingLoad({
      exerciseId: "treadmill",
      durationMinutes: 30,
      inclinePercent: Number.POSITIVE_INFINITY,
    })).toBe(30);
  });
});

describe("exerciseStrengthTrend", () => {
  const strength = (id: string, endedAt: string, weight: number, reps: number) => workout({
    id, endedAt, exercises: [{
      id: `exercise-${id}`, exerciseId: "bench", name: "Bench", notes: "", sets: [
        { id: `set-${id}`, weight, reps, rpe: null, completed: true, type: "working" },
        { id: `warmup-${id}`, weight: 400, reps: 10, rpe: null, completed: true, type: "warmup" },
        { id: `unfinished-${id}`, weight: 500, reps: 10, rpe: null, completed: false, type: "working" },
      ],
    }],
  });
  it("orders workouts chronologically and excludes warmups and incomplete sets", () => {
    const points = exerciseStrengthTrend([
      strength("new", "2026-10-14T12:00:00.000Z", 135, 8),
      strength("old", "2026-10-07T12:00:00.000Z", 125, 8),
    ], "bench");
    expect(points.map((point) => point.bestWeight)).toEqual([125, 135]);
    expect(points.map((point) => point.totalVolume)).toEqual([1000, 1080]);
    expect(exerciseStrengthTrend([], "bench")).toEqual([]);
  });
});

it("chooses the same preview without sorting reordered, tied or unrelated history", () => {
  const logs = ["lower-a", "upper-a", "lower-a", "other"].map((routineId, i) => workout({
    id: String(i), routineId, endedAt: `2026-12-0${[1, 2, 2, 3][i]}T10:00:00Z`,
  }));
  for (const history of [[], logs, logs.slice().reverse(), logs.slice(3)]) {
    const input = state(history);
    expect(nextGymRoutineId(input)).toEqual(recommendNextGymRoutine(input)?.routineId);
  }
});
