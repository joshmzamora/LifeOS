import { describe, expect, it } from "vitest";
import { parseOutlookCalendarIcs } from "./outlook-calendar-access";

describe("Outlook private ICS parsing", () => {
  it("reads one-off UTC events", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:one-off@example.com",
      "SUMMARY:Physics review",
      "LOCATION:SCI 1.220",
      "DTSTART:20260827T150000Z",
      "DTEND:20260827T160000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const events = parseOutlookCalendarIcs(
      ics,
      new Date("2026-08-27T00:00:00Z"),
      new Date("2026-08-28T00:00:00Z"),
    );

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      title: "Physics review",
      location: "SCI 1.220",
      start: "2026-08-27T15:00:00.000Z",
      end: "2026-08-27T16:00:00.000Z",
    });
  });

  it("expands weekly Outlook events in Central time", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:class@example.com",
      "SUMMARY:PHYS 2325",
      "DTSTART;TZID=Central Standard Time:20260825T143000",
      "DTEND;TZID=Central Standard Time:20260825T154500",
      "RRULE:FREQ=WEEKLY;BYDAY=TU,TH",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const events = parseOutlookCalendarIcs(
      ics,
      new Date("2026-08-27T05:00:00Z"),
      new Date("2026-08-28T05:00:00Z"),
    );

    expect(events).toHaveLength(1);
    expect(events[0]?.title).toBe("PHYS 2325");
    expect(events[0]?.start).toBe("2026-08-27T19:30:00.000Z");
    expect(events[0]?.end).toBe("2026-08-27T20:45:00.000Z");
  });

  it("honors EXDATE exclusions", () => {
    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:class@example.com",
      "SUMMARY:Cancelled class",
      "DTSTART;TZID=Central Standard Time:20260825T143000",
      "DTEND;TZID=Central Standard Time:20260825T154500",
      "RRULE:FREQ=WEEKLY;BYDAY=TH",
      "EXDATE;TZID=Central Standard Time:20260827T143000",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const events = parseOutlookCalendarIcs(
      ics,
      new Date("2026-08-27T05:00:00Z"),
      new Date("2026-08-28T05:00:00Z"),
    );

    expect(events).toEqual([]);
  });
});