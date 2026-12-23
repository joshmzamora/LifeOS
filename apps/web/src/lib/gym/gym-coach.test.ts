import { describe, expect, it } from "vitest";
import { coachPlan, nextStop, withPlan, workoutGains } from "./gym-coach";
import type { ActiveGymWorkout, GymSet, GymWorkoutExercise, GymWorkoutLog } from "./gym-model";

let count = 0;
const set = (weight: number | null, reps: number | null, more: Partial<GymSet> = {}): GymSet => ({ id: `s${count++}`, weight, reps, rpe: null, completed: true, ...more });
const exercise = (exerciseId: string, sets: GymSet[], more: Partial<GymWorkoutExercise> = {}): GymWorkoutExercise => ({ id: `x-${exerciseId}`, exerciseId, name: exerciseId, notes: "", sets, ...more });
const log = (day: number, ...exercises: GymWorkoutExercise[]): GymWorkoutLog => ({ id: `w${day}`, name: "Upper", startedAt: `2026-12-${day}T18:00:00Z`, endedAt: `2026-12-${day}T19:00:00Z`, notes: "", restSeconds: 0, exercises });
const range = { minReps: 8, maxReps: 10 };

describe("the next weight", () => {
  it("goes up when every set reached the top of the range, and starts the reps over", () => {
    expect(coachPlan([log(10, exercise("bench", [set(100, 10), set(100, 10), set(100, 11)]))], "bench", "lb", range)).toMatchObject({ kind: "up", weight: 105, reps: [8], last: "100 × 10, 10, 11" });
    expect(coachPlan([log(10, exercise("bench", [set(60, 10)]))], "bench", "kg", range)).toMatchObject({ kind: "up", weight: 62.5 });
  });

  it("asks for a rep more until then, set by set", () => {
    expect(coachPlan([log(10, exercise("bench", [set(100, 10), set(100, 9), set(100, 8)]))], "bench", "lb", range)).toMatchObject({ kind: "reps", weight: 100, reps: [10, 10, 9] });
  });

  it("wants two extra reps before a jump that is big for a small weight", () => {
    const raise = (reps: number) => coachPlan([log(10, exercise("raise", [set(15, reps), set(15, reps)]))], "raise", "lb", range);
    expect(raise(10)).toMatchObject({ kind: "reps", weight: 15, reps: [11, 11] });
    expect(raise(12)).toMatchObject({ kind: "up", weight: 20 });
  });

  it("repeats after failure, ignores warmups and unfinished sets, and uses the latest workout that has the exercise", () => {
    expect(coachPlan([log(10, exercise("bench", [set(100, 10, { type: "failure" })]))], "bench", "lb", range)).toMatchObject({ kind: "again", weight: 100, reps: [10] });
    const history = [log(8, exercise("bench", [set(90, 10)])), log(12, exercise("row", [set(50, 10)])), log(10, exercise("bench", [set(45, 12, { type: "warmup" }), set(100, 8), set(100, null), set(100, 9, { completed: false })]))];
    expect(coachPlan(history, "bench", "lb", range)).toMatchObject({ kind: "reps", weight: 100, reps: [9] });
  });

  it("doesn't add weight when only a lighter set reached the top", () => {
    expect(coachPlan([log(10, exercise("bench", [set(100, 10), set(80, 12)]))], "bench", "lb", range).kind).toBe("reps");
  });

  it("knows bodyweight and a first time", () => {
    expect(coachPlan([log(10, exercise("pullup", [set(null, 6), set(null, 5)]))], "pullup", "lb", range)).toMatchObject({ kind: "reps", weight: null, reps: [7, 6], last: "6, 5 reps" });
    expect(coachPlan([], "bench", "lb", range)).toMatchObject({ kind: "first", weight: null, reps: [8], last: null });
  });
});

describe("a workout with the plan", () => {
  it("is filled in, except warmups and cardio", () => {
    const workout = { exercises: [
      exercise("bench", [set(45, 12, { completed: false, type: "warmup" }), set(null, null, { completed: false }), set(null, null, { completed: false })], { targetReps: { min: 8, max: 10 } }),
      exercise("run", [set(null, null, { completed: false, cardio: { durationSeconds: 600, distanceKm: 2 } })]),
    ] } as ActiveGymWorkout;
    const planned = withPlan(workout, [log(10, exercise("bench", [set(100, 10), set(100, 9)]))], "lb");
    expect(planned.exercises[0].sets.map(({ weight, reps }) => [weight, reps])).toEqual([[45, 12], [100, 10], [100, 10]]);
    expect(planned.exercises[1]).toBe(workout.exercises[1]);
  });

  it("gives a new exercise three sets, or as many as the workout prescribes", () => {
    const blank = () => set(null, null, { completed: false });
    const planned = withPlan({ exercises: [exercise("new", [blank()]), exercise("told", [blank(), blank()], { targetReps: { min: 5, max: 7 } })] } as ActiveGymWorkout, [], "lb");
    expect(planned.exercises.map(({ sets }) => sets.map(({ reps }) => reps))).toEqual([[8, 8, 8], [5, 5]]);
    expect(new Set(planned.exercises[0].sets.map(({ id }) => id)).size).toBe(3);
  });

  it("moves to the next open set, through a superset, and ends", () => {
    const open = () => set(1, 1, { completed: false });
    const done = () => set(1, 1);
    const [a, b, c] = [exercise("a", [done(), open()], { supersetGroup: "g" }), exercise("b", [open(), open()], { supersetGroup: "g" }), exercise("c", [open()])];
    expect(nextStop({ exercises: [a, b, c] }, { exerciseId: a.id, setId: a.sets[0].id })).toEqual({ exerciseId: b.id, setId: b.sets[0].id });
    const plain = exercise("p", [done(), open()]);
    expect(nextStop({ exercises: [plain, c] }, { exerciseId: plain.id, setId: plain.sets[0].id })).toEqual({ exerciseId: plain.id, setId: plain.sets[1].id });
    const finished = exercise("f", [done()]);
    expect(nextStop({ exercises: [c, finished] }, { exerciseId: finished.id, setId: "x" })).toEqual({ exerciseId: c.id, setId: c.sets[0].id });
    expect(nextStop({ exercises: [finished] }, { exerciseId: finished.id, setId: "x" })).toBeNull();
  });
});

it("says what went up, records first, and leaves the rest alone", () => {
  const history = [log(3, exercise("row", [set(80, 8)])), log(10, exercise("bench", [set(100, 8)]), exercise("row", [set(60, 8)]), exercise("curl", [set(30, 10)]))];
  const now = log(12, exercise("row", [set(65, 8)]), exercise("bench", [set(105, 8)]), exercise("curl", [set(30, 9)]), exercise("new", [set(10, 10)]));
  expect(workoutGains(now, [now, ...history])).toEqual([{ name: "bench", from: "100 × 8", to: "105 × 8", record: true }, { name: "row", from: "60 × 8", to: "65 × 8", record: false }]);
});
