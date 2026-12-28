import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adjacentLoad, afterExercise, coachPlan, recapTargets, nextStop, withPlan, workoutGains, type CoachPlan, type Stop } from "./gym-coach";
import type { ActiveGymWorkout, GymExerciseDefinition, GymSet, GymWorkoutExercise, GymWorkoutLog } from "./gym-model";

let count = 0;
const set = (weight: number | null, reps: number | null, more: Partial<GymSet> = {}): GymSet => ({ id: `s${count++}`, weight, reps, rpe: null, completed: true, ...more });
const exercise = (exerciseId: string, sets: GymSet[], more: Partial<GymWorkoutExercise> = {}): GymWorkoutExercise => ({ id: `x-${exerciseId}`, exerciseId, name: exerciseId, notes: "", sets, ...more });
const log = (day: number, ...exercises: GymWorkoutExercise[]): GymWorkoutLog => ({ id: `w${day}`, name: "Upper", startedAt: `2026-12-${day}T18:00:00Z`, endedAt: `2026-12-${day}T19:00:00Z`, notes: "", restSeconds: 0, exercises });
const range = { minReps: 8, maxReps: 10 };

const NOW = Date.parse("2026-12-14T18:00:00Z");
const plan = (sets: GymSet[], target = range) => coachPlan([log(10, exercise("bench", sets))], "bench", "lb", target, NOW);
const times = (planned: CoachPlan) => planned.sets.map(({ weight, reps }) => [weight, reps]);

describe("the next weight", () => {
  it("goes up when every set reached the top of the range, and starts the reps over", () => {
    const up = plan([set(100, 10), set(100, 10), set(100, 11)]);
    expect(up).toMatchObject({ kind: "up", last: "100 × 10, 10, 11" });
    expect(times(up)).toEqual([[105, 8], [105, 8], [105, 8]]);
    expect(times(coachPlan([log(10, exercise("bench", [set(60, 10)]))], "bench", "kg", range, NOW))).toEqual([[62.5, 8]]);
  });

  it("asks for a rep more until then, set by set", () => {
    const next = plan([set(100, 10), set(100, 9), set(100, 8)]);
    expect(next.kind).toBe("reps");
    expect(times(next)).toEqual([[100, 10], [100, 10], [100, 9]]);
  });

  it("wants two extra reps before a jump that is big for a small weight", () => {
    expect(times(plan([set(15, 10), set(15, 10)]))).toEqual([[15, 11], [15, 11]]);
    expect(plan([set(15, 12), set(15, 12)]).kind).toBe("up");
  });

  it("never puts the heaviest weight on the sets that led up to it", () => {
    const ramp = plan([set(45, 10), set(95, 9), set(135, 5)]);
    expect(ramp).toMatchObject({ kind: "reps", last: "45 × 10, 95 × 9, 135 × 5" });
    expect(times(ramp)).toEqual([[45, 10], [95, 10], [135, 6]]);
    expect(plan([set(100, 10), set(80, 15)]).sets[1]).toEqual({ weight: 80, reps: 15 });
  });

  it("doesn't go up after a workout that was cut short, and goes down when the weight was far too much", () => {
    expect(plan([set(100, 12), set(100, null, { completed: false })])).toMatchObject({ kind: "reps", line: "Same weight. Do every set this time." });
    const down = plan([set(140, 3), set(140, 2)]);
    expect(down).toMatchObject({ kind: "down", line: "Down 15 lb, so you can get to 8." });
    expect(times(down)).toEqual([[125, 8], [125, 8]]);
  });

  it("repeats after failure or a long break, ignores warmups, and uses the latest workout that has the exercise", () => {
    expect(times(plan([set(100, 10, { type: "failure" })]))).toEqual([[100, 10]]);
    expect(coachPlan([log(10, exercise("bench", [set(100, 12)]))], "bench", "lb", range, NOW + 40 * 86_400_000)).toMatchObject({ kind: "again", sets: [{ weight: 100, reps: 12 }] });
    const history = [log(8, exercise("bench", [set(90, 10)])), log(12, exercise("row", [set(50, 10)])), log(10, exercise("bench", [set(45, 12, { type: "warmup" }), set(100, 8), set(100, null), set(100, 9, { completed: false })]))];
    expect(times(coachPlan(history, "bench", "lb", range, NOW))).toEqual([[100, 9]]);
  });

  it("keeps adding reps without weight, and knows a first time", () => {
    const pullups = plan([set(null, 14), set(null, 5)]);
    expect(pullups).toMatchObject({ kind: "reps", last: "14, 5 reps" });
    expect(times(pullups)).toEqual([[null, 15], [null, 6]]);
    expect(coachPlan([], "bench", "lb", range)).toMatchObject({ kind: "first", sets: [{ weight: null, reps: 8 }], last: null });
  });
});

describe("a workout with the plan", () => {
  beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ["Date"] }); });
  afterEach(() => { vi.useRealTimers(); });
  const library = [{ id: "run", name: "Run", muscle: "Cardio", equipment: "Cardio" }] as GymExerciseDefinition[];
  const blank = (more: Partial<GymSet> = {}) => set(null, null, { completed: false, ...more });
  const planned = (exercises: GymWorkoutExercise[], history: GymWorkoutLog[] = []) =>
    withPlan({ exercises } as ActiveGymWorkout, history, "lb", library).exercises.map(({ sets }) => sets.map(({ weight, reps }) => [weight, reps]));

  it("is filled in, except warmups and cardio, even the first time", () => {
    expect(planned([
      exercise("bench", [set(45, 12, { completed: false, type: "warmup" }), blank(), blank()], { targetReps: { min: 8, max: 10 } }),
      exercise("run", [blank()]),
    ], [log(10, exercise("bench", [set(100, 10), set(100, 9)]))])).toEqual([[[45, 12], [100, 10], [100, 10]], [[null, null]]]);
  });

  it("gives an exercise without a prescription as many sets as last time in any routine, or three", () => {
    const history = [log(10, exercise("shared", [set(50, 10), set(50, 10), set(50, 9), set(50, 9)]))];
    expect(planned([exercise("new", [blank()]), exercise("shared", [blank()]), exercise("told", [blank(), blank()], { targetReps: { min: 5, max: 7 } })], history))
      .toEqual([[[null, 8], [null, 8], [null, 8]], [[50, 11], [50, 11], [50, 10], [50, 10]], [[null, 5], [null, 5]]]);
  });

  it("takes turns all the way through a superset", () => {
    const three = () => [blank(), blank(), blank()];
    const workout = { exercises: [exercise("a", three(), { supersetGroup: "g" }), exercise("b", three(), { supersetGroup: "g" }), exercise("c", [blank()])] };
    const order: string[] = [];
    let at: Stop | null = { exerciseId: "x-a", setId: workout.exercises[0].sets[0].id };
    while (at) {
      const stop: Stop = at;
      order.push(stop.exerciseId.slice(2));
      workout.exercises.find(({ id }) => id === stop.exerciseId)!.sets.find(({ id }) => id === stop.setId)!.completed = true;
      at = nextStop(workout, stop);
    }
    expect(order.join("")).toBe("abababc");
  });

  it("moves on by itself in order, and asks once something was skipped", () => {
    const one = (id: string, completed: boolean) => exercise(id, [set(1, 1, { completed })]);
    const after = (id: string, ...exercises: GymWorkoutExercise[]) => {
      const { stop, ask } = afterExercise({ exercises }, { exerciseId: `x-${id}`, setId: "" });
      return [stop?.exerciseId.slice(2), ask];
    };
    expect(after("a", one("a", true), one("b", false), one("c", false))).toEqual(["b", false]);
    expect(after("c", one("a", true), one("b", false), one("c", true), one("d", false))).toEqual(["b", true]);
    // Only one left: nothing to ask.
    expect(after("c", one("a", true), one("b", false), one("c", true))).toEqual(["b", false]);
    expect(after("b", one("a", true), one("b", true))).toEqual([undefined, false]);
    const pair = { supersetGroup: "g" };
    expect(after("c", one("a", false), one("b", true), { ...one("c", true), ...pair }, { ...one("d", false), ...pair })).toEqual(["d", false]);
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

it("indexes a history once for the routine and refreshes when a past lift is edited", () => {
  const history = [log(10, exercise("bench", [set(90, 8)])), log(12, exercise("row", [set(70, 9)])), log(11, exercise("bench", [set(100, 9)]))];
  const parse = vi.spyOn(Date, "parse");
  try {
    expect(coachPlan(history, "bench", "lb", range, NOW).last).toBe("100 × 9");
    expect(coachPlan(history, "row", "lb", range, NOW).last).toBe("70 × 9");
    expect(coachPlan(history, "squat", "lb", range, NOW).last).toBeNull();
    expect(parse).toHaveBeenCalledTimes(3);
    expect(coachPlan(history.slice(0, 2), "bench", "lb", range, NOW).last).toBe("90 × 8");
  } finally { parse.mockRestore(); }
});

describe("available equipment", () => {
  const stack = { minimum: 15, step: 10 };
  it("moves from a typed value onto the stack and handles fractional plates", () => {
    expect(adjacentLoad(100, 1, stack)).toBe(105);
    expect(adjacentLoad(100, -1, stack)).toBe(95);
    expect(adjacentLoad(105, 1, stack)).toBe(115);
    expect(adjacentLoad(0, 1, stack)).toBe(15);
    expect(adjacentLoad(15, -1, stack)).toBe(0);
    expect(adjacentLoad(22.5, 1, { minimum: 20, step: 1.25 })).toBe(23.75);
  });

  it("uses the actual increase for the large jump guard and respects the minimum", () => {
    const next = (weight: number, reps: number) =>
      coachPlan([log(10, exercise("bench", [set(weight, reps)]))], "bench", "lb", range, NOW, stack);
    expect(next(55, 10).kind).toBe("reps");
    expect(next(55, 12).sets[0].weight).toBe(65);
    expect(next(100, 8).sets[0].weight).toBe(95);
    expect(next(100, 10).sets[0].weight).toBe(105);
    expect(next(105, 4).sets[0].weight).toBe(85);
    expect(next(10, 15).kind).toBe("again");
  });

  it("keeps a saved increment specific to a lift and a unit", () => {
    const lifts = ["bench", "row"].map(id => exercise(id, [set(100, 12)]));
    const workout = log(10, ...lifts.map(item => exercise(item.exerciseId, [set(null, null, { completed: false })])));
    const equipment = { "lb:bench": { minimum: 0, step: 10 } };
    vi.useFakeTimers();
    try {
      vi.setSystemTime(NOW);
      const weights = (unit: "lb" | "kg") => withPlan(workout, [log(10, ...lifts)], unit, [], equipment).exercises.map(item => item.sets[0].weight);
      expect(weights("lb")).toEqual([110, 105]);
      expect(weights("kg")).toEqual([102.5, 102.5]);
    } finally { vi.useRealTimers(); }
  });
});

describe("recap targets", () => {
  it("shows the first working set that changes and respects custom ranges", () => {
    const result = recapTargets(log(10, exercise("bench", [
      set(50, 6, { type: "warmup" }), set(100, 10), set(100, 8),
    ], { targetReps: { min: 6, max: 10 } })), "lb");
    expect(result[0].index).toBe(1);
    expect(result[0].rows).toEqual([
      { position: 1, today: "100 lb × 10", next: "100 lb × 10" },
      { position: 2, today: "100 lb × 8", next: "100 lb × 9" },
    ]);
  });

  it("uses the saved load grid and avoids increasing a missed or failed lift", () => {
    const result = recapTargets(log(10,
      exercise("press", [set(50, 12)]),
      exercise("row", [set(50, 12), set(50, 12, { completed: false })]),
      exercise("curl", [set(50, 12, { rpe: 10 })]),
    ), "kg", { "kg:press": { minimum: 0, step: 5 } });
    expect(result.map(lift => lift.rows[0].next)).toEqual(["55 kg × 8", "50 kg × 12", "50 kg × 12"]);
  });

  it("keeps the working set number when an earlier set is skipped", () => {
    const [lift] = recapTargets(log(10, exercise("press", [
      set(30, 8, { type: "warmup" }), set(60, 10, { completed: false }), set(60, 9),
    ])), "lb");
    expect(lift.partial).toBe(true);
    expect(lift.rows[0]).toEqual({ position: 2, today: "60 lb × 9", next: "60 lb × 10" });
  });

  it("omits unlogged exercises, warm-ups and cardio and keeps bodyweight in reps", () => {
    const result = recapTargets(log(10,
      exercise("skipped", [set(50, 10, { completed: false })]),
      exercise("warm", [set(20, 8, { type: "warmup" })]),
      exercise("bike", [set(null, null, { cardio: { durationSeconds: 120, distanceKm: 1 } })]),
      exercise("push-up", [set(null, 8)]),
    ), "lb");
    expect(result).toHaveLength(1);
    expect(result[0].rows[0]).toEqual({ position: 1, today: "8 reps", next: "9 reps" });
  });
});
