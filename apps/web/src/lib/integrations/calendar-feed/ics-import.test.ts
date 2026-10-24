import { describe, expect, it } from "vitest";
import { parseOutlookIcs } from "./ics-import";

function calendar(...events: string[]): string {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR", ""].join("\r\n");
}

function event(lines: string[]): string {
  return ["BEGIN:VEVENT", ...lines, "END:VEVENT"].join("\r\n");
}

describe("Outlook ICS import", () => {
  it("reads Outlook Windows time zones without shifting local calendar time", () => {
    const result = parseOutlookIcs(calendar(
      event([
        "UID:central@example.com",
        "SUMMARY:Central event",
        "DTSTART;TZID=Central Standard Time:20260824T100000",
        "DTEND;TZID=Central Standard Time:20260824T111500",
      ]),
      event([
        "UID:eastern@example.com",
        "SUMMARY:Eastern event",
        "DTSTART;TZID=Eastern Standard Time:20260817T143000",
        "DTEND;TZID=Eastern Standard Time:20260817T150000",
      ]),
    ));

    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.input.start).toBe("2026-08-17T18:30:00.000Z");
    expect(result.items[1]?.input.start).toBe("2026-08-24T15:00:00.000Z");
  });

  it("keeps a weekly Outlook series as one LifeOS recurring event when exceptions do not change it", () => {
    const result = parseOutlookIcs(calendar(
      event([
        "UID:class@lifeos",
        "SUMMARY:Physics lab",
        "DESCRIPTION:Section 601\\nFall 2026",
        "LOCATION:SCI 1.119",
        "DTSTART;TZID=Central Standard Time:20260827T190000",
        "DTEND;TZID=Central Standard Time:20260827T214500",
        "RRULE:FREQ=WEEKLY;UNTIL=20261204T010000Z;INTERVAL=1;BYDAY=TH;WKST=MO",
      ]),
      event([
        "UID:class@lifeos",
        "RECURRENCE-ID;TZID=Central Standard Time:20260903T190000",
        "SUMMARY:Physics lab",
        "DESCRIPTION:Section 601\\nFall 2026",
        "LOCATION:SCI 1.119",
        "DTSTART;TZID=Central Standard Time:20260903T190000",
        "DTEND;TZID=Central Standard Time:20260903T214500",
      ]),
    ));

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.input.recurrence).toEqual({
      frequency: "weekly",
      interval: 1,
      daysOfWeek: [4],
      until: "2026-12-04T01:00:00.000Z",
    });
    expect(result.items[0]?.input.category).toBe("UT Dallas");
  });

  it("expands a series when an Outlook recurrence exception changes one occurrence", () => {
    const result = parseOutlookIcs(calendar(
      event([
        "UID:series@example.com",
        "SUMMARY:Career fair",
        "DTSTART;TZID=Central Standard Time:20260909T100000",
        "DTEND;TZID=Central Standard Time:20260909T150000",
        "RRULE:FREQ=WEEKLY;UNTIL=20260923T150000Z;INTERVAL=1;BYDAY=WE;WKST=SU",
      ]),
      event([
        "UID:series@example.com",
        "RECURRENCE-ID;TZID=Central Standard Time:20260916T100000",
        "SUMMARY:Career fair - bring resume",
        "DTSTART;TZID=Central Standard Time:20260916T100000",
        "DTEND;TZID=Central Standard Time:20260916T150000",
      ]),
    ));

    expect(result.items.map((item) => item.input.title)).toEqual([
      "Career fair",
      "Career fair - bring resume",
      "Career fair",
    ]);
    expect(result.items.every((item) => item.input.recurrence === undefined)).toBe(true);
    expect(result.items[1]?.recurrenceKey).toBe("20260916T100000");
  });

  it("imports an Outlook all-day event as the full local calendar day", () => {
    const result = parseOutlookIcs(calendar(event([
      "UID:all-day@example.com",
      "SUMMARY:Teaching Assistant Meeting",
      "DTSTART;VALUE=DATE:20260820",
      "DTEND;VALUE=DATE:20260821",
    ])));

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.input.start).toBe("2026-08-20T05:00:00.000Z");
    expect(result.items[0]?.input.end).toBe("2026-08-21T05:00:00.000Z");
    expect(result.items[0]?.input.notes).toContain("All-day event imported from Outlook.");
  });

  it("unfolds long Outlook UID lines before parsing", () => {
    const result = parseOutlookIcs(calendar(event([
      "UID:040000008200E00074C5B7101A82E00800000000",
      " 100000000ABCDEF",
      "SUMMARY:Robot",
      "DTSTART;TZID=Central Standard Time:20260829T160000",
      "DTEND;TZID=Central Standard Time:20260830T000000",
    ])));

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.uid).toBe("040000008200E00074C5B7101A82E00800000000100000000ABCDEF");
  });

  it("imports COUNT-limited weekly series as finite events instead of endless recurrence", () => {
    const result = parseOutlookIcs(calendar(event([
      "UID:short-series@example.com",
      "SUMMARY:Three study sessions",
      "DTSTART;TZID=Central Standard Time:20260907T100000",
      "DTEND;TZID=Central Standard Time:20260907T110000",
      "RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=MO,WE;WKST=MO",
    ])));

    expect(result.items.map((item) => item.recurrenceKey)).toEqual([
      "20260907T100000",
      "20260909T100000",
      "20260914T100000",
    ]);
    expect(result.items.every((item) => item.input.recurrence === undefined)).toBe(true);
    expect(result.warnings).toEqual([]);
  });

  it("counts cancelled occurrences toward a COUNT-limited series", () => {
    const result = parseOutlookIcs(calendar(
      event([
        "UID:cancelled-series@example.com",
        "SUMMARY:Weekly appointment",
        "DTSTART;TZID=Central Standard Time:20260909T100000",
        "DTEND;TZID=Central Standard Time:20260909T110000",
        "RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=WE",
      ]),
      event([
        "UID:cancelled-series@example.com",
        "RECURRENCE-ID;TZID=Central Standard Time:20260916T100000",
        "STATUS:CANCELLED",
        "DTSTART;TZID=Central Standard Time:20260916T100000",
        "DTEND;TZID=Central Standard Time:20260916T110000",
      ]),
    ));

    expect(result.items.map((item) => item.recurrenceKey)).toEqual([
      "20260909T100000",
      "20260923T100000",
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("does not turn an invalid recurrence COUNT into an endless event", () => {
    const result = parseOutlookIcs(calendar(event([
      "UID:invalid-count@example.com",
      "SUMMARY:Malformed weekly appointment",
      "DTSTART;TZID=Central Standard Time:20260909T100000",
      "DTEND;TZID=Central Standard Time:20260909T110000",
      "RRULE:FREQ=WEEKLY;COUNT=0;BYDAY=WE",
    ])));

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.input.recurrence).toBeUndefined();
    expect(result.warnings).toEqual([
      "Imported only the first occurrence of “Malformed weekly appointment” because its recurrence COUNT is invalid.",
    ]);
  });
});
