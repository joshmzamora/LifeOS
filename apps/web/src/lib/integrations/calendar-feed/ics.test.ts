import { describe, expect, it } from "vitest";
import type { LifeOSSnapshot } from "@lifeos/core";
import { classCalendarEvents, renderLifeOSClassCalendar } from "./ics";

const snapshot: LifeOSSnapshot = {
  schemaVersion: 2,
  tasks: [],
  routines: [],
  workSessions: [],
  events: [
    {
      id: "class-1",
      createdAt: "2026-08-20T12:00:00.000Z",
      updatedAt: "2026-08-21T12:00:00.000Z",
      title: "ENGR 2300 · Linear Algebra",
      start: "2026-08-25T08:30:00-05:00",
      end: "2026-08-25T09:45:00-05:00",
      category: "UT Dallas",
      schedulingType: "fixed",
      notes: "Section 501 · Location: ECSN 2.126\nFall 2026.",
      recurrence: {
        frequency: "weekly",
        interval: 1,
        daysOfWeek: [2, 4],
        until: "2026-12-09T23:59:59-06:00",
      },
    },
    {
      id: "personal-1",
      createdAt: "2026-08-20T12:00:00.000Z",
      updatedAt: "2026-08-21T12:00:00.000Z",
      title: "Dinner",
      start: "2026-08-25T18:00:00-05:00",
      end: "2026-08-25T19:00:00-05:00",
      category: "Personal",
      schedulingType: "fixed",
    },
  ],
};

describe("LifeOS class calendar feed", () => {
  it("exports only fixed UT Dallas classes", () => {
    expect(classCalendarEvents(snapshot).map((event) => event.id)).toEqual(["class-1"]);
    const ics = renderLifeOSClassCalendar(snapshot, "Josh");
    expect(ics).toContain("X-WR-CALNAME:LifeOS - Josh");
    expect(ics).toContain("SUMMARY:ENGR 2300 · Linear Algebra");
    expect(ics).not.toContain("SUMMARY:Dinner");
  });

  it("keeps recurring class times in America/Chicago and emits a weekly rule", () => {
    const ics = renderLifeOSClassCalendar(snapshot, "Josh");
    expect(ics).toContain("DTSTART;TZID=America/Chicago:20260825T083000");
    expect(ics).toContain("DTEND;TZID=America/Chicago:20260825T094500");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU,TH;UNTIL=20261210T055959Z");
  });

  it("falls back to a valid weekly interval when persisted recurrence data is non-finite", () => {
    const invalidIntervalSnapshot: LifeOSSnapshot = {
      ...snapshot,
      events: snapshot.events.map((event) => event.id === "class-1"
        ? { ...event, recurrence: event.recurrence ? { ...event.recurrence, interval: Number.NaN } : undefined }
        : event),
    };
    const ics = renderLifeOSClassCalendar(invalidIntervalSnapshot, "Josh");
    expect(ics).toContain("RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=TU,TH");
    expect(ics).not.toContain("INTERVAL=NaN");
  });

  it("uses stable event ids so Outlook updates instead of duplicating", () => {
    const first = renderLifeOSClassCalendar(snapshot, "Josh");
    const second = renderLifeOSClassCalendar(snapshot, "Josh");
    expect(first).toContain("UID:lifeos-class-1@lifeos");
    expect(second).toContain("UID:lifeos-class-1@lifeos");
  });
});
