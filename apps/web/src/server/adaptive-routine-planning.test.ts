import type { Routine } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { adaptiveRoutineDecision, routineForAdaptiveWindow } from "./adaptive-routine-planning";

const TIME_ZONE = "America/Chicago";

function routine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "gym",
    title: "Gym",
    active: true,
    daysOfWeek: [1, 2, 3, 4, 5, 6],
    preferredWindow: { start: "16:00", end: "19:00" },
    estimatedMinutes: 75,
    schedulingType: "flexible",
    adaptive: {
      timesPerWeek: 3,
      preferredDays: [1, 3, 5],
      avoidDays: [0],
      recoveryHours: 36,
    },
    createdAt: "2026-08-20T12:00:00.000Z",
    updatedAt: "2026-08-20T12:00:00.000Z",
    ...overrides,
  };
}

function dayWindow(day: number) {
  const date = 24 + day;
  return {
    start: `2026-08-${String(date).padStart(2, "0")}T05:00:00.000Z`,
    end: `2026-08-${String(date + 1).padStart(2, "0")}T05:00:00.000Z`,
  };
}

describe("adaptive routine planning", () => {
  it("tries preferred weekdays first", () => {
    expect(adaptiveRoutineDecision(routine(), dayWindow(0), TIME_ZONE).includeToday).toBe(true); // Mon
    expect(adaptiveRoutineDecision(routine(), dayWindow(1), TIME_ZONE).includeToday).toBe(false); // Tue
    expect(adaptiveRoutineDecision(routine(), dayWindow(2), TIME_ZONE).includeToday).toBe(true); // Wed
  });

  it("subtracts committed occurrences from the weekly target", () => {
    const withThreeCommitted = routine({
      planned: [
        { blockId: "m", start: "2026-08-24T21:00:00.000Z", end: "2026-08-24T22:15:00.000Z", appliedAt: "2026-08-24T12:00:00.000Z", planFingerprint: "a" },
        { blockId: "w", start: "2026-08-26T21:00:00.000Z", end: "2026-08-26T22:15:00.000Z", appliedAt: "2026-08-26T12:00:00.000Z", planFingerprint: "b" },
        { blockId: "f", start: "2026-08-28T21:00:00.000Z", end: "2026-08-28T22:15:00.000Z", appliedAt: "2026-08-28T12:00:00.000Z", planFingerprint: "c" },
      ],
    });
    const decision = adaptiveRoutineDecision(withThreeCommitted, dayWindow(5), TIME_ZONE);
    expect(decision.committedThisWeek).toBe(3);
    expect(decision.remainingTarget).toBe(0);
    expect(decision.includeToday).toBe(false);
  });

  it("uses a fallback day when preferred days can no longer meet the target", () => {
    const thursday = adaptiveRoutineDecision(routine({
      adaptive: {
        timesPerWeek: 3,
        preferredDays: [1],
        recoveryHours: 0,
      },
    }), dayWindow(3), TIME_ZONE);
    expect(thursday.includeToday).toBe(true);
    expect(thursday.reason).toContain("fallback");
  });

  it("respects recovery from a committed occurrence", () => {
    const tuesday = adaptiveRoutineDecision(routine({
      planned: [
        { blockId: "m", start: "2026-08-24T21:00:00.000Z", end: "2026-08-24T22:15:00.000Z", appliedAt: "2026-08-24T12:00:00.000Z", planFingerprint: "a" },
      ],
    }), dayWindow(1), TIME_ZONE);
    expect(tuesday.includeToday).toBe(false);
    expect(tuesday.reason).toContain("Recovery");
  });

  it("converts an included adaptive routine to the requested weekday for the existing scheduler", () => {
    const monday = routineForAdaptiveWindow(routine(), dayWindow(0), TIME_ZONE);
    expect(monday?.daysOfWeek).toEqual([1]);
  });

  it("leaves legacy routines unchanged", () => {
    const legacy = routine({ adaptive: undefined });
    expect(routineForAdaptiveWindow(legacy, dayWindow(0), TIME_ZONE)).toBe(legacy);
  });
});
