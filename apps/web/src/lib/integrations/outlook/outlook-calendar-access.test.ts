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

  const calendar = (...events: string[][]) => [
    "BEGIN:VCALENDAR", ...events.flatMap((lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"]), "END:VCALENDAR",
  ].join("\r\n");
  /** Titles and starts on one Dallas day. */
  const on = (day: string, ics: string) => {
    const start = new Date(`${day}T05:00:00Z`);
    return parseOutlookCalendarIcs(ics, start, new Date(start.getTime() + 86_400_000))
      .map((event) => `${event.title} ${event.start}`);
  };
  const at = (day: string, hour = "10") => [
    `DTSTART;TZID=Central Standard Time:${day}T${hour}0000`, `DTEND;TZID=Central Standard Time:${day}T${hour}3000`,
  ];

  it("shows a moved occurrence only at its new time and drops a cancelled one", () => {
    const ics = calendar(
      ["UID:sync@example.com", "SUMMARY:Sync", ...at("20260901"), "RRULE:FREQ=WEEKLY;BYDAY=TU"],
      ["UID:sync@example.com", "SUMMARY:Sync", "RECURRENCE-ID;TZID=Central Standard Time:20260908T100000", ...at("20260908", "14")],
      ["UID:sync@example.com", "SUMMARY:Sync", "STATUS:CANCELLED", "RECURRENCE-ID:20260915T150000Z", ...at("20260915")],
    );
    expect(on("2026-09-08", ics)).toEqual(["Sync 2026-09-08T19:00:00.000Z"]);
    expect(on("2026-09-15", ics)).toEqual([]);
    expect(on("2026-09-22", ics)).toEqual(["Sync 2026-09-22T15:00:00.000Z"]);
  });

  it("ends a series after its number of occurrences", () => {
    const ics = calendar(["UID:three@example.com", "SUMMARY:Workshop", ...at("20260901"), "RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=TU,TH"]);
    expect(on("2026-09-08", ics)).toHaveLength(1);
    expect(on("2026-09-10", ics)).toEqual([]);
    expect(on("2026-09-15", ics)).toEqual([]);
  });

  it("repeats every other week by calendar week", () => {
    const ics = calendar(["UID:biweekly@example.com", "SUMMARY:Advising", ...at("20260902"), "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE"]);
    expect(on("2026-09-07", ics)).toEqual([]);
    expect(on("2026-09-14", ics)).toHaveLength(1);
    expect(on("2026-09-16", ics)).toHaveLength(1);
  });

  it("keeps the time of a series written in UTC", () => {
    const ics = calendar([
      "UID:zoom@example.com", "SUMMARY:Call", "DTSTART:20260901T190000Z", "DTEND:20260901T200000Z", "RRULE:FREQ=WEEKLY;BYDAY=TU",
    ]);
    expect(on("2026-09-08", ics)).toEqual(["Call 2026-09-08T19:00:00.000Z"]);
  });

  it("reads quoted zone names, escaped backslashes and a date-only end", () => {
    const zone = 'TZID="(UTC-06:00) Central Time (US & Canada)"';
    const ics = calendar([
      "UID:room@example.com", "SUMMARY:Read \\\\notes", `DTSTART;${zone}:20260901T100000`, `DTEND;${zone}:20260901T103000`,
      "RRULE:FREQ=WEEKLY;UNTIL=20260908;BYDAY=TU",
    ]);
    expect(on("2026-09-08", ics)).toEqual(["Read \\notes 2026-09-08T15:00:00.000Z"]);
  });
});
