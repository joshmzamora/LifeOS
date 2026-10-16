import type { Routine } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  createRoutineEntity,
  editRoutineEntity,
  setRoutineActiveEntity,
  type RoutineInput,
} from "./routine-operations";

const CREATED_AT = "2026-08-09T18:00:00.000Z";
const UPDATED_AT = "2026-08-09T19:00:00.000Z";

const input: RoutineInput = {
  title: " Morning reset ",
  active: true,
  daysOfWeek: [5, 1, 3, 1],
  preferredWindow: { start: "07:00", end: "08:00" },
  estimatedMinutes: 30,
  schedulingType: "fixed",
  notes: "  Stretch and journal  ",
};

function existing(overrides: Partial<Routine> = {}): Routine {
  return {
    ...createRoutineEntity(input, { id: "routine-1", now: CREATED_AT }),
    planned: [
      {
        blockId: "block-1",
        start: "2026-08-10T07:00:00.000Z",
        end: "2026-08-10T07:30:00.000Z",
        planFingerprint: "1234567890abcdef",
        appliedAt: CREATED_AT,
        occurrenceDate: "2026-08-10",
      },
    ],
    ...overrides,
  };
}

describe("routine lifecycle helpers", () => {
  it("creates a normalized active routine", () => {
    expect(createRoutineEntity(input, { id: "routine-1", now: CREATED_AT })).toEqual(
      expect.objectContaining({
        id: "routine-1",
        title: "Morning reset",
        active: true,
        daysOfWeek: [1, 3, 5],
        preferredWindow: { start: "07:00", end: "08:00" },
        estimatedMinutes: 30,
        schedulingType: "fixed",
        notes: "Stretch and journal",
        createdAt: CREATED_AT,
        updatedAt: CREATED_AT,
        source: { kind: "manual" },
      }),
    );
  });

  it("edits a routine and invalidates committed planned timing", () => {
    const updated = editRoutineEntity(
      existing(),
      {
        ...input,
        title: "Morning reset v2",
        daysOfWeek: [1, 2, 4],
        preferredWindow: { start: "08:00", end: "09:00" },
        estimatedMinutes: 45,
        schedulingType: "flexible",
      },
      UPDATED_AT,
    );

    expect(updated).toMatchObject({
      title: "Morning reset v2",
      daysOfWeek: [1, 2, 4],
      preferredWindow: { start: "08:00", end: "09:00" },
      estimatedMinutes: 45,
      schedulingType: "flexible",
      updatedAt: UPDATED_AT,
    });
    expect(updated.planned).toBeUndefined();
  });

  it("toggles active state and invalidates committed planned timing", () => {
    const deactivated = setRoutineActiveEntity(existing(), false, UPDATED_AT);
    expect(deactivated.active).toBe(false);
    expect(deactivated.updatedAt).toBe(UPDATED_AT);
    expect(deactivated.planned).toBeUndefined();

    expect(setRoutineActiveEntity(deactivated, false, "later")).toBe(deactivated);
  });
});
