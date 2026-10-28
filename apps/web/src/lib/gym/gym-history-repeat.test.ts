import { describe, expect, it } from "vitest";
import { createWorkoutFromHistory, type GymWorkoutLog } from "./gym-model";

const saved: GymWorkoutLog = {
  id: "old-workout", routineId: "edited-or-deleted-routine", name: "Original session",
  startedAt: "2026-10-01T12:00:00Z", endedAt: "2026-10-01T13:00:00Z",
  notes: "Old session note", restSeconds: 75,
  exercises: [
    {
      id: "old-lift", exerciseId: "deleted-custom-lift", name: "Original lift",
      notes: "Keep elbows tucked", supersetGroup: "pair-1",
      targetReps: { min: 6, max: 10 },
      sets: [
        { id: "old-set-1", weight: 135, reps: 8, rpe: 8, completed: true, type: "warmup" },
        { id: "old-set-2", weight: 155, reps: 6, rpe: 9, completed: true, type: "working" },
      ],
    },
    {
      id: "old-cardio", exerciseId: "old-interval", name: "Intervals",
      notes: "", supersetGroup: "pair-1",
      sets: [{
        id: "old-cardio-set", weight: null, reps: null, rpe: null, completed: true,
        cardio: { durationSeconds: 15, distanceKm: 0.2, inclinePercent: 4, calories: 6 },
      }],
    },
  ],
};

describe("historical Gym workout repeat", () => {
  it("uses the selected snapshot, including custom exercises and cardio, rather than the current routine", () => {
    const repeated = createWorkoutFromHistory(saved);
    expect(repeated.name).toBe(saved.name);
    expect(repeated.routineId).toBe(saved.routineId);
    expect(repeated.restSeconds).toBe(75);
    expect(repeated.notes).toBe("");
    expect(repeated.exercises.map((exercise) => exercise.exerciseId)).toEqual(["deleted-custom-lift", "old-interval"]);
    expect(repeated.exercises[0].targetReps).toEqual({ min: 6, max: 10 });
    expect(repeated.exercises.map((exercise) => exercise.supersetGroup)).toEqual(["pair-1", "pair-1"]);
    expect(repeated.exercises[0].notes).toBe("Keep elbows tucked");
    expect(repeated.exercises[0].sets.map((set) => set.type)).toEqual(["warmup", "working"]);
    expect(repeated.exercises[0].sets.map((set) => set.weight)).toEqual([135, 155]);
    expect(repeated.exercises[1].sets[0].cardio).toEqual({
      durationSeconds: 15, distanceKm: 0.2, inclinePercent: 4, calories: 6,
    });
  });

  it("generates fresh IDs and unfinished sets without changing history", () => {
    const repeated = createWorkoutFromHistory(saved);
    const another = createWorkoutFromHistory(saved);
    expect(repeated.id).not.toBe(saved.id);
    expect(repeated.id).not.toBe(another.id);
    expect(repeated.exercises[0].id).not.toBe(saved.exercises[0].id);
    expect(repeated.exercises[0].sets[0].id).not.toBe(saved.exercises[0].sets[0].id);
    expect(repeated.exercises[0].sets[0].id).not.toBe(another.exercises[0].sets[0].id);
    expect(repeated.exercises.flatMap((exercise) => exercise.sets).every((set) => !set.completed)).toBe(true);
    repeated.exercises[1].sets[0].cardio!.durationSeconds = 60;
    repeated.exercises[0].targetReps!.min = 4;
    expect(saved.exercises[1].sets[0].cardio!.durationSeconds).toBe(15);
    expect(saved.exercises[0].targetReps!.min).toBe(6);
    expect(saved.exercises[0].sets[0].completed).toBe(true);
  });
});
