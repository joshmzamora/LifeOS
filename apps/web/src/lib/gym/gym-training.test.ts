import { expect, it } from "vitest";
import { matchingSet, repRecords, trainingReport, warmupPlan } from "./gym-training";
import type { GymSet, GymWorkoutLog } from "./gym-model";

const set = (weight: number, type: GymSet["type"] = "working"): GymSet =>
  ({ id: String(weight), weight, type, reps: 8, completed: true, rpe: null });
const now = Date.UTC(2026, 11, 27);
function workout(days: number): GymWorkoutLog {
  const end = now - days * 86_400_000;
  return { id: String(days), name: "A", notes: "", restSeconds: 60,
    startedAt: new Date(end - 1800000).toISOString(), endedAt: new Date(end).toISOString(),
    exercises: [
      { id: "press", name: "Smith Bench Press", exerciseId: "smith-bench", notes: "",
        sets: [set(100), set(50, "warmup"), { ...set(200), completed: false }] },
      { id: "custom", name: "Push-up", exerciseId: "deleted", notes: "", sets: [set(0)] },
      { id: "run", name: "Run", exerciseId: "run", notes: "", sets: [{ ...set(1), cardio: { durationSeconds: 60, distanceKm: 1 } }] },
    ] };
}

it("compares adjacent windows without counting the same set twice", () => {
  const state = { history: [0, 6, 7, 14, 40, -1].map(workout), customExercises: [] };
  const report = trainingReport(state, 7, now);
  expect(report.current).toEqual({ sessions: 2, minutes: 60, sets: 4, volume: 1600 });
  expect(report.previous.sessions).toBe(1);
  expect(report.groups.map(row => [row.muscle, row.count, row.prior])).toEqual([["Chest", 2, 1], ["Other", 2, 1]]);
  expect(report.groups[0].lifts.get("Smith Bench Press")).toBe(2);
  expect(trainingReport(state, 30, now).current.sessions).toBe(4);
  expect(trainingReport(state, 0, now).current.sessions).toBe(5);
});

it("rounds once per available weight and never adds a working load", () => {
  expect(warmupPlan(100, 45, 5, true)).toEqual([{ weight: 50, reps: 6 }, { weight: 75, reps: 3 }]);
  expect(warmupPlan(50, 45, 5, false)).toEqual([{ weight: 45, reps: 8 }]);
  expect(warmupPlan(63, 20, 2.5, false).map(s => s.weight)).toEqual([25, 37.5, 50]);
  expect(warmupPlan(45, 45, 5, false)).toEqual([]);
  expect(warmupPlan(10, 0, 0, true)).toEqual([]);
  expect(warmupPlan(10, 0, 10, true)).toEqual([]);
});

it("aligns previous working sets even when warm-up counts change", () => {
  const last = [set(40, "warmup"), set(100), set(95)];
  expect(matchingSet(last, [set(0)], 0)?.weight).toBe(100);
  const next = [set(20, "warmup"), set(30, "warmup"), set(0), set(0)];
  expect(matchingSet(last, next, 1)).toBeUndefined();
  expect(matchingSet(last, next, 3)?.weight).toBe(95);
  expect(matchingSet(last.slice(0, 1), next, 2, true)).toBeUndefined();
});

it("shows actual best loads for each rep count and keeps the first date of a tie", () => {
  const recent = workout(1), older = workout(3);
  recent.exercises[0].sets.push({ ...set(115), reps: 5 }, set(250, "warmup"));
  expect(repRecords([recent, older], "smith-bench")).toEqual([
    { reps: 5, weight: 115, date: recent.endedAt },
    { reps: 8, weight: 100, date: older.endedAt },
  ]);
});
