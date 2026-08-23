import { describe, expect, it } from "vitest";
import { normalizeAdaptiveRoutinePolicy, selectAdaptiveRoutineCandidates } from "./adaptive-routine-policy";

const candidates = [
  { id: "mon", start: "2026-08-24T16:00:00Z", end: "2026-08-24T17:00:00Z", dayOfWeek: 1, availableMinutes: 90 },
  { id: "tue", start: "2026-08-25T16:00:00Z", end: "2026-08-25T17:00:00Z", dayOfWeek: 2, availableMinutes: 90 },
  { id: "wed", start: "2026-08-26T16:00:00Z", end: "2026-08-26T17:00:00Z", dayOfWeek: 3, availableMinutes: 90 },
  { id: "fri", start: "2026-08-28T16:00:00Z", end: "2026-08-28T17:00:00Z", dayOfWeek: 5, availableMinutes: 90 },
];

describe("adaptive routine policy", () => {
  it("normalizes unsafe frequency, recovery and weekday inputs", () => {
    expect(normalizeAdaptiveRoutinePolicy({
      timesPerWeek: 99,
      preferredDays: [3, 3, 9, 1],
      avoidDays: [-1, 0],
      recoveryHours: 999,
    })).toEqual({
      timesPerWeek: 7,
      preferredDays: [1, 3],
      avoidDays: [0],
      recoveryHours: 168,
    });
  });

  it("normalizes non-finite numeric policy values instead of crashing selection", () => {
    expect(normalizeAdaptiveRoutinePolicy({
      timesPerWeek: Number.NaN,
      recoveryHours: Number.NaN,
    })).toEqual({
      timesPerWeek: 1,
      recoveryHours: 0,
    });

    expect(normalizeAdaptiveRoutinePolicy({
      timesPerWeek: Infinity,
      recoveryHours: Infinity,
    })).toEqual({
      timesPerWeek: 7,
      recoveryHours: 168,
    });

    const result = selectAdaptiveRoutineCandidates({
      timesPerWeek: Number.NaN,
      recoveryHours: Number.NaN,
    }, candidates);
    expect(result.selected).toHaveLength(1);
    expect(result.shortfall).toBe(0);
  });

  it("uses preferred days without requiring an exact fixed weekday", () => {
    const result = selectAdaptiveRoutineCandidates({
      timesPerWeek: 2,
      preferredDays: [1, 3],
    }, candidates);
    expect(result.selected.map((item) => item.id)).toEqual(["mon", "wed"]);
    expect(result.shortfall).toBe(0);
  });

  it("honors recovery spacing and falls back to another viable day", () => {
    const result = selectAdaptiveRoutineCandidates({
      timesPerWeek: 2,
      preferredDays: [1, 2, 3],
      recoveryHours: 36,
    }, candidates);
    expect(result.selected.map((item) => item.id)).toEqual(["mon", "wed"]);
  });

  it("maximizes weekly coverage before preference score when recovery creates a greedy trap", () => {
    const result = selectAdaptiveRoutineCandidates({
      timesPerWeek: 2,
      preferredDays: [3],
      recoveryHours: 60,
    }, [candidates[0], candidates[2], candidates[3]]);
    expect(result.selected.map((item) => item.id)).toEqual(["mon", "fri"]);
    expect(result.shortfall).toBe(0);
  });

  it("does not schedule avoided days", () => {
    const result = selectAdaptiveRoutineCandidates({
      timesPerWeek: 2,
      preferredDays: [1, 3],
      avoidDays: [1],
    }, candidates);
    expect(result.selected.map((item) => item.id)).toEqual(["tue", "wed"]);
  });

  it("reports a shortfall instead of violating recovery constraints", () => {
    const result = selectAdaptiveRoutineCandidates({
      timesPerWeek: 4,
      recoveryHours: 72,
    }, candidates.slice(0, 3));
    expect(result.selected.length).toBe(1);
    expect(result.shortfall).toBe(3);
  });
});
