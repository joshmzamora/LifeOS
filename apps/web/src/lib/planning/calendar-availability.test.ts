import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { calendarAvailability } from "./calendar-availability";

function snapshot(): LifeOSSnapshot {
  return {
    schemaVersion: 2,
    events: [{
      id: "engr-evening",
      createdAt: "2026-08-20T00:00:00.000Z",
      updatedAt: "2026-08-20T00:00:00.000Z",
      title: "ENGR 2300 · Tuesday evening meeting",
      start: "2026-08-25T19:00:00-05:00",
      end: "2026-08-25T19:50:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      recurrence: {
        frequency: "weekly",
        interval: 1,
        daysOfWeek: [2],
        until: "2026-12-09T23:59:59-06:00",
      },
    }],
    tasks: [{
      id: "resume-task",
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      title: "Resume edits",
      priority: "normal",
      schedulingType: "flexible",
      completed: false,
    }],
    routines: [],
    workSessions: [{
      id: "resume-work",
      createdAt: "2026-09-01T00:00:00.000Z",
      updatedAt: "2026-09-01T00:00:00.000Z",
      taskId: "resume-task",
      plannedStart: "2026-09-17T15:00:00-05:00",
      plannedEnd: "2026-09-17T16:00:00-05:00",
      status: "planned",
      planFingerprint: "test",
      planningWindow: { start: "2026-09-17T08:00:00-05:00", end: "2026-09-17T22:00:00-05:00" },
      chunk: { index: 1, count: 1, plannedMinutes: 60 },
      schedulerReason: "test",
      provenance: { kind: "manual" },
    }],
  };
}

describe("calendarAvailability", () => {
  it("detects an evening recurring class in Central time even though it is the next UTC day", () => {
    const result = calendarAvailability(
      snapshot(),
      "2026-09-15T19:15:00-05:00",
      "2026-09-15T19:30:00-05:00",
    );
    expect(result.free).toBe(false);
    expect(result.conflicts.map((item) => item.title)).toContain("ENGR 2300 · Tuesday evening meeting");
  });

  it("keeps the same recurring class conflict after daylight saving time ends", () => {
    const result = calendarAvailability(
      snapshot(),
      "2026-11-10T19:15:00-06:00",
      "2026-11-10T19:30:00-06:00",
    );
    expect(result.free).toBe(false);
    expect(result.conflicts[0]?.start).toBe("2026-11-11T01:00:00.000Z");
  });

  it("treats active planned work as busy and names the related task", () => {
    const result = calendarAvailability(
      snapshot(),
      "2026-09-17T15:30:00-05:00",
      "2026-09-17T15:45:00-05:00",
    );
    expect(result.free).toBe(false);
    expect(result.conflicts.some((item) => item.title === "Resume edits")).toBe(true);
  });

  it("does not treat reversed or zero-duration work sessions as busy", () => {
    const data = snapshot();
    data.events = [];
    data.workSessions = [
      {
        ...data.workSessions[0],
        id: "reversed",
        plannedStart: "2026-09-17T17:00:00-05:00",
        plannedEnd: "2026-09-17T14:00:00-05:00",
      },
      {
        ...data.workSessions[0],
        id: "zero-duration",
        plannedStart: "2026-09-17T15:00:00-05:00",
        plannedEnd: "2026-09-17T15:00:00-05:00",
      },
    ];

    const result = calendarAvailability(
      data,
      "2026-09-17T13:00:00-05:00",
      "2026-09-17T18:00:00-05:00",
    );

    expect(result.free).toBe(true);
    expect(result.conflicts).toEqual([]);
  });

  it("continues to reserve time for a valid work session spanning midnight", () => {
    const data = snapshot();
    data.events = [];
    data.workSessions = [{
      ...data.workSessions[0],
      plannedStart: "2026-09-17T23:30:00-05:00",
      plannedEnd: "2026-09-18T00:30:00-05:00",
    }];

    const result = calendarAvailability(
      data,
      "2026-09-18T00:00:00-05:00",
      "2026-09-18T00:15:00-05:00",
    );

    expect(result.free).toBe(false);
    expect(result.conflicts.map((block) => block.id)).toEqual(["resume-work"]);
  });
});
