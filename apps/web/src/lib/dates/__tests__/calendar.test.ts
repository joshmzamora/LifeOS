import { describe, expect, it } from "vitest";
import type { Event } from "@lifeos/core";
import { expandEvents, getWeekDays, startOfWeek } from "../calendar";

const baseEvent: Event = {
  id: "class-1",
  title: "Chemistry",
  start: "2026-08-03T09:00:00.000Z",
  end: "2026-08-03T10:00:00.000Z",
  category: "Class",
  schedulingType: "fixed",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
};

describe("calendar helpers", () => {
  it("starts a week on Monday", () => {
    const monday = startOfWeek(new Date(2026, 7, 9));
    expect(monday.getDay()).toBe(1);
    expect(monday.getDate()).toBe(3);
    expect(getWeekDays(monday)).toHaveLength(7);
  });

  it("expands weekly events inside the requested range", () => {
    const event: Event = {
      ...baseEvent,
      start: new Date(2026, 7, 3, 9).toISOString(),
      end: new Date(2026, 7, 3, 10).toISOString(),
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1, 3] },
    };
    const occurrences = expandEvents(
      [event],
      new Date(2026, 7, 3),
      new Date(2026, 7, 9, 23, 59),
    );

    expect(occurrences).toHaveLength(2);
    expect(occurrences.map((item) => item.start.getDay())).toEqual([1, 3]);
  });

  it("does not include non-recurring events that only touch a range boundary", () => {
    const rangeStart = new Date(2026, 7, 4, 0, 0, 0, 0);
    const rangeEnd = new Date(2026, 7, 5, 0, 0, 0, 0);
    const endsAtStart: Event = {
      ...baseEvent,
      id: "ends-at-start",
      start: new Date(2026, 7, 3, 23).toISOString(),
      end: rangeStart.toISOString(),
    };
    const startsAtEnd: Event = {
      ...baseEvent,
      id: "starts-at-end",
      start: rangeEnd.toISOString(),
      end: new Date(2026, 7, 5, 1).toISOString(),
    };

    expect(expandEvents([endsAtStart, startsAtEnd], rangeStart, rangeEnd)).toEqual([]);
  });

  it("applies the same range-boundary rule to recurring occurrences", () => {
    const rangeStart = new Date(2026, 7, 10, 0, 0, 0, 0);
    const rangeEnd = new Date(2026, 7, 11, 0, 0, 0, 0);
    const event: Event = {
      ...baseEvent,
      start: new Date(2026, 7, 3, 0, 0).toISOString(),
      end: new Date(2026, 7, 3, 1, 0).toISOString(),
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [2] },
    };

    expect(expandEvents([event], rangeStart, rangeEnd)).toEqual([]);
  });

  it("includes an overnight recurring occurrence that starts before the range", () => {
    const event: Event = {
      ...baseEvent,
      start: new Date(2026, 7, 3, 23, 0).toISOString(),
      end: new Date(2026, 7, 4, 1, 0).toISOString(),
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
    };
    const rangeStart = new Date(2026, 7, 11, 0, 0, 0, 0);
    const rangeEnd = new Date(2026, 7, 11, 2, 0, 0, 0);
    const occurrences = expandEvents([event], rangeStart, rangeEnd);

    expect(occurrences).toHaveLength(1);
    expect(occurrences[0].start).toEqual(new Date(2026, 7, 10, 23, 0));
    expect(occurrences[0].end).toEqual(new Date(2026, 7, 11, 1, 0));
  });

  it("does not generate a recurrence after its exact until time", () => {
    const event: Event = {
      ...baseEvent,
      start: new Date(2026, 7, 3, 15, 0).toISOString(),
      end: new Date(2026, 7, 3, 16, 0).toISOString(),
      recurrence: {
        frequency: "weekly",
        interval: 1,
        daysOfWeek: [1],
        until: new Date(2026, 7, 10, 12, 0).toISOString(),
      },
    };

    expect(expandEvents(
      [event],
      new Date(2026, 7, 10, 0, 0),
      new Date(2026, 7, 11, 0, 0),
    )).toEqual([]);
  });

  it("keeps recurring week intervals stable across daylight-saving changes", () => {
    const originalTimeZone = process.env.TZ;
    process.env.TZ = "America/Chicago";

    try {
      const event: Event = {
        ...baseEvent,
        start: new Date(2026, 2, 2, 9).toISOString(),
        end: new Date(2026, 2, 2, 10).toISOString(),
        recurrence: { frequency: "weekly", interval: 2, daysOfWeek: [1] },
      };
      const occurrences = expandEvents(
        [event],
        new Date(2026, 2, 2),
        new Date(2026, 2, 16, 23, 59),
      );

      expect(occurrences.map((item) => item.start.getDate())).toEqual([2, 16]);
    } finally {
      process.env.TZ = originalTimeZone;
    }
  });
});
