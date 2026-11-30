import type { LifeOSSnapshot } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { calendarAvailability, calendarAvailabilityBatch } from "./calendar-availability";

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

describe("calendarAvailabilityBatch", () => {
  it("matches independent checks, preserving order, exclusions, work sessions, and DST", () => {
    const data = snapshot();
    const ranges = [
      { id: "fall", start: "2026-11-10T19:15:00-06:00", end: "2026-11-10T19:30:00-06:00" },
      { id: "work", start: "2026-09-17T15:30:00-05:00", end: "2026-09-17T15:45:00-05:00" },
      { id: "class", start: "2026-09-15T19:15:00-05:00", end: "2026-09-15T19:30:00-05:00" },
      { id: "excluded", start: "2026-09-15T19:15:00-05:00", end: "2026-09-15T19:30:00-05:00", excludeEventId: "engr-evening" },
      { id: "adjacent", start: "2026-09-15T19:50:00-05:00", end: "2026-09-15T20:00:00-05:00" },
      { id: "same-work-id", start: "2026-09-17T15:30:00-05:00", end: "2026-09-17T15:45:00-05:00", excludeEventId: "resume-work" },
      { id: "far", start: "2040-01-01T15:00:00Z", end: "2040-01-01T16:00:00Z" },
      { id: "next-day", start: "2026-09-16T08:00:00-05:00", end: "2026-09-16T09:00:00-05:00" },
    ];
    expect(calendarAvailabilityBatch(data, ranges)).toEqual(ranges.map((range) => ({
      id: range.id,
      ...calendarAvailability(data, range.start, range.end, range),
    })));
  });

  it("rejects an invalid range even when other ranges are valid", () => {
    expect(() => calendarAvailabilityBatch(snapshot(), [
      { id: "valid", start: "2026-09-15T12:00:00Z", end: "2026-09-15T13:00:00Z" },
      { id: "invalid", start: "2026-09-15T13:00:00Z", end: "2026-09-15T12:00:00Z" },
    ])).toThrow("Availability requires a valid start and end time.");
  });
});
