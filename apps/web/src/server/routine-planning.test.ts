import type { LifeOSSnapshot, Routine } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { editRoutineEntity } from "../lib/routines/routine-operations";
import { createWorkspaceSchedulePlan } from "./planning";

const CREATED_AT = "2026-08-09T18:00:00.000Z";
const WINDOW = {
  start: "2026-08-10T07:00:00.000Z",
  end: "2026-08-10T12:00:00.000Z",
};

function routine(overrides: Partial<Routine> = {}): Routine {
  return {
    id: "routine-active",
    title: "Morning reset",
    active: true,
    daysOfWeek: [1],
    preferredWindow: { start: "08:00", end: "09:00" },
    estimatedMinutes: 30,
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function snapshot(routines: Routine[]): LifeOSSnapshot {
  return { events: [], tasks: [], routines, workSessions: [], schemaVersion: 2 };
}

describe("routine planning integration", () => {
  it("exposes active routines to the scheduler and hides inactive routines", () => {
    const plan = createWorkspaceSchedulePlan(
      snapshot([
        routine(),
        routine({ id: "routine-inactive", title: "Inactive reset", active: false }),
      ]),
      { window: WINDOW },
    );

    expect(plan.blocks.map((block) => block.entityId)).toEqual(["routine-active"]);
    expect(plan.blocks.some((block) => block.entityId === "routine-inactive")).toBe(false);
  });

  it("replans an edited routine after obsolete committed timing is invalidated", () => {
    const committed = routine({
      planned: [
        {
          blockId: "old-block",
          start: "2026-08-10T08:00:00.000Z",
          end: "2026-08-10T08:30:00.000Z",
          planFingerprint: "1234567890abcdef",
          appliedAt: CREATED_AT,
          occurrenceDate: "2026-08-10",
        },
      ],
    });

    const beforeEdit = createWorkspaceSchedulePlan(snapshot([committed]), { window: WINDOW });
    expect(beforeEdit.blocks).toEqual([]);

    const edited = editRoutineEntity(
      committed,
      {
        title: committed.title,
        active: true,
        daysOfWeek: [1],
        preferredWindow: { start: "09:00", end: "10:00" },
        estimatedMinutes: 45,
        schedulingType: "fixed",
        adaptive: undefined,
        notes: undefined,
      },
      "2026-08-09T19:00:00.000Z",
    );

    expect(edited.planned).toBeUndefined();
    const afterEdit = createWorkspaceSchedulePlan(snapshot([edited]), { window: WINDOW });
    expect(afterEdit.blocks).toEqual([
      expect.objectContaining({
        entityId: "routine-active",
        entityType: "routine",
        start: "2026-08-10T09:00:00.000Z",
        end: "2026-08-10T09:45:00.000Z",
      }),
    ]);
  });

  it("plans an adaptive routine on a preferred day while the weekly target remains open", () => {
    const plan = createWorkspaceSchedulePlan(
      snapshot([
        routine({
          title: "Gym",
          schedulingType: "flexible",
          daysOfWeek: [1, 2, 3, 4, 5, 6],
          preferredWindow: { start: "08:00", end: "10:00" },
          estimatedMinutes: 60,
          adaptive: {
            timesPerWeek: 3,
            preferredDays: [1, 3, 5],
            recoveryHours: 36,
          },
        }),
      ]),
      { window: WINDOW },
    );

    expect(plan.blocks).toEqual([
      expect.objectContaining({
        entityId: "routine-active",
        entityType: "routine",
        start: "2026-08-10T08:00:00.000Z",
        end: "2026-08-10T09:00:00.000Z",
      }),
    ]);
  });

  it("does not add an adaptive occurrence after the weekly target is already committed", () => {
    const plan = createWorkspaceSchedulePlan(
      snapshot([
        routine({
          title: "Gym",
          schedulingType: "flexible",
          daysOfWeek: [1, 2, 3, 4, 5, 6],
          adaptive: { timesPerWeek: 1, preferredDays: [1, 3, 5] },
          planned: [
            {
              blockId: "monday-gym",
              start: "2026-08-10T08:00:00.000Z",
              end: "2026-08-10T08:30:00.000Z",
              planFingerprint: "abcdef1234567890",
              appliedAt: CREATED_AT,
              occurrenceDate: "2026-08-10",
            },
          ],
        }),
      ]),
      {
        window: {
          start: "2026-08-12T07:00:00.000Z",
          end: "2026-08-12T12:00:00.000Z",
        },
      },
    );

    expect(plan.blocks).toEqual([]);
  });
});
