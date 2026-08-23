import type { Event, LifeOSSnapshot, Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { createWorkspaceSchedulePlan } from "./planning";
import { transitionReservations } from "./transition-reservations";

const CREATED_AT = "2026-08-10T00:00:00.000Z";
const WINDOW = {
  start: "2026-08-10T12:00:00.000Z",
  end: "2026-08-10T15:00:00.000Z",
};

function event(id: string, start: string, end: string, location?: string): Event {
  return {
    id,
    title: id,
    start,
    end,
    category: "Calendar",
    schedulingType: "fixed",
    notes: location ? `Location: ${location}` : undefined,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

function task(): Task {
  return {
    id: "task-1",
    title: "Quick study block",
    estimatedMinutes: 25,
    priority: "normal",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

function snapshot(events: Event[]): LifeOSSnapshot {
  return { events, tasks: [task()], routines: [], workSessions: [], schemaVersion: 2 };
}

describe("transition reservations", () => {
  it("reserves preparation plus campus travel before known locations", () => {
    const reservations = transitionReservations([
      event("class-a", "2026-08-10T13:00:00.000Z", "2026-08-10T13:30:00.000Z", "ECSW 1.315"),
      event("class-b", "2026-08-10T14:00:00.000Z", "2026-08-10T14:30:00.000Z", "SCI 1.220"),
    ], WINDOW, "UTC");

    expect(reservations).toEqual([
      expect.objectContaining({
        id: "transition:class-a:2026-08-10T13:00:00.000Z",
        start: "2026-08-10T12:50:00.000Z",
        end: "2026-08-10T13:00:00.000Z",
      }),
      expect.objectContaining({
        id: "transition:class-b:2026-08-10T14:00:00.000Z",
        start: "2026-08-10T13:45:00.000Z",
        end: "2026-08-10T14:00:00.000Z",
      }),
    ]);
  });

  it("uses the smaller same-location transition when consecutive commitments share a place", () => {
    const reservations = transitionReservations([
      event("class-a", "2026-08-10T13:00:00.000Z", "2026-08-10T13:30:00.000Z", "SCI 1.220"),
      event("class-b", "2026-08-10T14:00:00.000Z", "2026-08-10T14:30:00.000Z", "SCI 1.220"),
    ], WINDOW, "UTC");
    expect(reservations[1]).toEqual(expect.objectContaining({
      start: "2026-08-10T13:50:00.000Z",
      end: "2026-08-10T14:00:00.000Z",
    }));
  });

  it("normalizes capitalization and whitespace before deciding a location changed", () => {
    const reservations = transitionReservations([
      event("class-a", "2026-08-10T13:00:00.000Z", "2026-08-10T13:30:00.000Z", "SCI   1.220"),
      event("class-b", "2026-08-10T14:00:00.000Z", "2026-08-10T14:30:00.000Z", "  sci 1.220  "),
    ], WINDOW, "UTC");
    expect(reservations[1]).toEqual(expect.objectContaining({
      start: "2026-08-10T13:50:00.000Z",
      end: "2026-08-10T14:00:00.000Z",
    }));
  });

  it("does not invent transition time for commitments with no location", () => {
    const reservations = transitionReservations([
      event("class-a", "2026-08-10T13:00:00.000Z", "2026-08-10T13:30:00.000Z"),
    ], WINDOW, "UTC");
    expect(reservations).toEqual([]);
  });

  it("prevents flexible work from consuming a gap that is actually needed for transition", () => {
    const located = event(
      "class",
      "2026-08-10T14:00:00.000Z",
      "2026-08-10T14:30:00.000Z",
      "SCI 1.220",
    );
    const plan = createWorkspaceSchedulePlan(snapshot([located]), {
      window: {
        start: "2026-08-10T13:30:00.000Z",
        end: "2026-08-10T14:30:00.000Z",
      },
      rules: {
        timeZone: "UTC",
        dayStartsAt: "13:30",
        dayEndsAt: "14:30",
        minimumBreakMinutes: 0,
        workingWindows: {},
      },
    });
    expect(plan.blocks).toEqual([]);
    expect(plan.unscheduled).toEqual([
      expect.objectContaining({ entityId: "task-1", reason: "insufficient_capacity" }),
    ]);
  });
});
