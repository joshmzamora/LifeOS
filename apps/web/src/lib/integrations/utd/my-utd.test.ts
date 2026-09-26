import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_UTD_HOME_PREFERENCES,
  moveUtdHomeModule,
  nextUtdLifeCommitment,
  normalizeUtdHomePreferences,
  rankUtdHomeModules,
} from "./my-utd";

const NOW = new Date("2026-08-11T17:30:00-05:00");

function snapshot(overrides: Partial<LifeOSSnapshot> = {}): LifeOSSnapshot {
  return {
    events: [],
    tasks: [],
    routines: [],
    workSessions: [],
    schemaVersion: 2,
    ...overrides,
  };
}

describe("My UTD preferences", () => {
  it("preserves a stored order and appends newly known modules", () => {
    const normalized = normalizeUtdHomePreferences({
      moduleOrder: ["parking", "dining"],
      hiddenModules: ["recreation", "fake"],
      favorites: ["ecsw", "coursebook", "fake"],
    });
    expect(normalized.moduleOrder).toEqual(["parking", "dining", "transit", "library", "recreation"]);
    expect(normalized.hiddenModules).toEqual(["recreation"]);
    expect(normalized.favorites).toEqual(["ecsw", "coursebook"]);
    expect(normalized.autoRank).toBe(true);
  });

  it("auto-ranks mobile answers from usage with a useful default order", () => {
    expect(rankUtdHomeModules(DEFAULT_UTD_HOME_PREFERENCES, {})).toEqual(["dining", "recreation", "library"]);
    expect(rankUtdHomeModules(DEFAULT_UTD_HOME_PREFERENCES, { parking: 4, transit: 2 })).toEqual(["parking", "transit", "dining"]);
  });

  it("respects manual order when automatic ranking is off", () => {
    expect(rankUtdHomeModules({
      ...DEFAULT_UTD_HOME_PREFERENCES,
      moduleOrder: ["library", "recreation", "dining", "parking", "transit"],
      autoRank: false,
    }, { dining: 20 })).toEqual(["library", "recreation", "dining"]);
  });

  it("moves modules without losing the rest of the layout", () => {
    const moved = moveUtdHomeModule(DEFAULT_UTD_HOME_PREFERENCES, "transit", -1);
    expect(moved.moduleOrder).toEqual(["dining", "transit", "parking", "library", "recreation"]);
  });
});

describe("nextUtdLifeCommitment", () => {
  it("chooses the next fixed event and extracts a location note", () => {
    const next = nextUtdLifeCommitment(snapshot({
      events: [{
        id: "class",
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        title: "ENGR 2300",
        start: "2026-08-11T18:15:00-05:00",
        end: "2026-08-11T19:15:00-05:00",
        category: "Class",
        schedulingType: "fixed",
        notes: "Location: ECSW 1.315\nBring notes",
      }],
    }), NOW);
    expect(next).toMatchObject({ kind: "event", title: "ENGR 2300", location: "ECSW 1.315" });
  });

  it("uses the next occurrence of a recurring event after the original week has passed", () => {
    const now = new Date("2026-08-24T08:00:00-05:00");
    const next = nextUtdLifeCommitment(snapshot({
      events: [{
        id: "weekly-class",
        createdAt: "2026-08-01T12:00:00Z",
        updatedAt: "2026-08-01T12:00:00Z",
        title: "ENGR 2300",
        start: "2026-08-03T10:00:00-05:00",
        end: "2026-08-03T11:00:00-05:00",
        category: "Class",
        schedulingType: "fixed",
        notes: "Location: ECSW 1.315",
        recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
      }],
    }), now);

    expect(next).toMatchObject({
      kind: "event",
      id: "weekly-class",
      title: "ENGR 2300",
      location: "ECSW 1.315",
    });
    expect(Date.parse(next?.start ?? "")).toBe(new Date("2026-08-24T10:00:00-05:00").getTime());
  });

  it("uses the task title for a nearer planned work session", () => {
    const next = nextUtdLifeCommitment(snapshot({
      events: [{
        id: "later",
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        title: "Dinner",
        start: "2026-08-11T20:00:00-05:00",
        end: "2026-08-11T21:00:00-05:00",
        category: "Personal",
        schedulingType: "fixed",
      }],
      tasks: [{
        id: "task",
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        title: "Review statics",
        priority: "normal",
        schedulingType: "flexible",
        completed: false,
      }],
      workSessions: [{
        id: "session",
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
        taskId: "task",
        plannedStart: "2026-08-11T18:00:00-05:00",
        plannedEnd: "2026-08-11T18:45:00-05:00",
        status: "planned",
        planFingerprint: "plan",
        planningWindow: { start: "2026-08-11T17:00:00-05:00", end: "2026-08-11T22:00:00-05:00" },
        chunk: { index: 1, count: 1, plannedMinutes: 45 },
        schedulerReason: "planned",
        provenance: { kind: "scheduler" },
      }],
    }), NOW);
    expect(next).toMatchObject({ kind: "work-session", title: "Review statics" });
  });
});
