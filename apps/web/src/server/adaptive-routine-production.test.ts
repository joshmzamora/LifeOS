import type { LifeOSSnapshot, PlannedTiming, Routine } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { createWorkspaceSchedulePlan } from "./planning";

const CREATED_AT = "2026-08-09T18:00:00.000Z";

function windowFor(day: number) {
  return {
    start: `2026-08-${String(day).padStart(2, "0")}T00:00:00.000Z`,
    end: `2026-08-${String(day + 1).padStart(2, "0")}T00:00:00.000Z`,
  };
}

function timing(day: number, id = `planned-${day}`): PlannedTiming {
  return {
    blockId: id,
    start: `2026-08-${String(day).padStart(2, "0")}T08:00:00.000Z`,
    end: `2026-08-${String(day).padStart(2, "0")}T08:30:00.000Z`,
    planFingerprint: `fingerprint-${day}`,
    appliedAt: CREATED_AT,
    occurrenceDate: `2026-08-${String(day).padStart(2, "0")}`,
    timeZone: "UTC",
  };
}

function adaptiveRoutine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "gym",
    title: "Gym",
    active: true,
    daysOfWeek: [1, 2, 3, 4, 5],
    preferredWindow: { start: "08:00", end: "10:00" },
    estimatedMinutes: 60,
    schedulingType: "flexible",
    adaptive: {
      timesPerWeek: 3,
      preferredDays: [1, 3, 5],
      recoveryHours: 24,
    },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function snapshot(routine: Routine): LifeOSSnapshot {
  return { events: [], tasks: [], routines: [routine], workSessions: [], schemaVersion: 2 };
}

function planFor(routine: Routine, day: number) {
  return createWorkspaceSchedulePlan(snapshot(routine), {
    window: windowFor(day),
    rules: {
      timeZone: "UTC",
      dayStartsAt: "07:00",
      dayEndsAt: "22:00",
      minimumBreakMinutes: 10,
      workingWindows: {},
    },
  });
}

describe("adaptive routine production planning", () => {
  it("keeps a non-preferred day open when enough preferred days remain", () => {
    const routine = adaptiveRoutine({ planned: [timing(10)] });
    expect(planFor(routine, 11).blocks).toEqual([]);
    expect(planFor(routine, 12).blocks).toEqual([
      expect.objectContaining({ entityId: "gym", entityType: "routine" }),
    ]);
  });

  it("uses a fallback day when later preferred capacity is not enough to meet the weekly target", () => {
    const routine = adaptiveRoutine({
      adaptive: {
        timesPerWeek: 3,
        preferredDays: [1, 3, 5],
        avoidDays: [5],
      },
      planned: [timing(10), timing(12)],
    });
    expect(planFor(routine, 13).blocks).toEqual([
      expect.objectContaining({ entityId: "gym", entityType: "routine" }),
    ]);
  });

  it("does not exceed the weekly target when committed occurrences already satisfy it", () => {
    const routine = adaptiveRoutine({ planned: [timing(10), timing(12), timing(14)] });
    expect(planFor(routine, 14).blocks).toEqual([]);
  });

  it("respects recovery spacing against already committed routine timing", () => {
    const routine = adaptiveRoutine({
      daysOfWeek: [1, 2, 3],
      adaptive: {
        timesPerWeek: 2,
        preferredDays: [2, 3],
        recoveryHours: 36,
      },
      planned: [timing(10)],
    });
    expect(planFor(routine, 11).blocks).toEqual([]);
    expect(planFor(routine, 12).blocks).toEqual([
      expect.objectContaining({ entityId: "gym", entityType: "routine" }),
    ]);
  });

  it("leaves legacy routines on their existing exact-day behavior", () => {
    const legacy = adaptiveRoutine({ adaptive: undefined, daysOfWeek: [2] });
    expect(planFor(legacy, 11).blocks).toEqual([
      expect.objectContaining({ entityId: "gym", entityType: "routine" }),
    ]);
  });
});
