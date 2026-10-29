import { describe, expect, it } from "vitest";
import type { GymSet, GymWorkoutLog } from "@/lib/gym/gym-model";
import {
  convertSetUnit,
  convertWorkoutLogUnit,
  plateBreakdown,
  previousSetLabel,
  setBadge,
  setTypeName,
} from "./gym-surface-helpers";

function set(overrides: Partial<GymSet> = {}): GymSet {
  return {
    id: "set-1",
    weight: 135,
    reps: 8,
    rpe: null,
    completed: false,
    ...overrides,
  };
}

describe("Gym surface helpers", () => {
  it("builds an exact per-side plate breakdown", () => {
    expect(plateBreakdown(225, 45, "lb")).toEqual({
      plates: [{ weight: 45, count: 2 }],
      remainder: 0,
    });
  });

  it("labels set types consistently", () => {
    expect(setBadge(set({ type: "warmup" }), 0)).toBe("W");
    expect(setBadge(set({ type: "drop" }), 1)).toBe("D");
    expect(setBadge(set({ type: "failure" }), 2)).toBe("F");
    expect(setBadge(set({ type: "working" }), 2)).toBe("3");
    expect(setTypeName("failure")).toBe("To failure");
  });

  it("restores deleted sets in the selected unit without changing cardio", () => {
    const original = set({
      cardio: { durationSeconds: 300, distanceKm: 1.5, inclinePercent: 2 },
    });
    const restored = convertSetUnit(original, "lb", "kg");
    expect(restored.weight).toBe(61.2);
    expect(restored.cardio).toEqual(original.cardio);
    expect(restored.reps).toBe(8);
    expect(original.weight).toBe(135);
    expect(convertSetUnit(restored, "kg", "lb").weight).toBeCloseTo(135, 0);
    expect(convertSetUnit(original, "lb", "lb")).toBe(original);
  });

  it("restores finished and deleted workout snapshots using current units", () => {
    const log: GymWorkoutLog = {
      id: "workout-2",
      name: "Push",
      startedAt: "2026-10-01T18:00:00.000Z",
      endedAt: "2026-10-01T19:00:00.000Z",
      restSeconds: 90,
      notes: "keep",
      exercises: [{
        id: "exercise-log-2",
        exerciseId: "bench-press",
        name: "Bench Press",
        notes: "slow reps",
        sets: [set({ completed: true })],
      }],
    };
    const restored = convertWorkoutLogUnit(log, "lb", "kg");
    expect(restored.exercises[0].sets[0].weight).toBe(61.2);
    expect(restored.exercises[0].sets[0].completed).toBe(true);
    expect(restored.exercises[0].notes).toBe("slow reps");
    expect(restored.notes).toBe("keep");
    expect(log.exercises[0].sets[0].weight).toBe(135);
    expect(convertWorkoutLogUnit(restored, "kg", "lb").exercises[0].sets[0].weight).toBeCloseTo(135, 0);
    expect(convertWorkoutLogUnit(log, "lb", "lb")).toBe(log);
  });

  it("uses the latest recorded set when showing previous performance", () => {
    const history: GymWorkoutLog[] = [{
      id: "workout-1",
      name: "Push",
      startedAt: "2026-10-01T18:00:00.000Z",
      endedAt: "2026-10-01T19:00:00.000Z",
      restSeconds: 90,
      notes: "",
      exercises: [{
        id: "exercise-log-1",
        exerciseId: "bench-press",
        name: "Bench Press",
        notes: "",
        sets: [set({ id: "a", weight: 185, reps: 5, completed: true })],
      }],
    }];

    expect(previousSetLabel(history, "bench-press", 0)).toBe("185 × 5");
  });
});
