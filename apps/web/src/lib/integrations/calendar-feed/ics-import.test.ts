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

describe("Outlook ICS import of real exports", () => {
  const weekly = (...extra: string[]) => event([
    "UID:weekly@example.com",
    "SUMMARY:Lab",
    "DTSTART;TZID=Central Standard Time:20260909T100000",
    "DTEND;TZID=Central Standard Time:20260909T110000",
    "RRULE:FREQ=WEEKLY;UNTIL=20260930T150000Z;BYDAY=WE",
    ...extra,
  ]);
  const starts = (text: string) => parseOutlookIcs(text).items.map((item) => item.input.start);

  it("leaves out occurrences deleted from a series", () => {
    const expected = ["2026-09-09T15:00:00.000Z", "2026-09-30T15:00:00.000Z"];
    expect(starts(calendar(weekly("EXDATE;TZID=Central Standard Time:20260916T100000,20260923T100000")))).toEqual(expected);
    expect(starts(calendar(weekly("EXDATE:20260916T150000Z", "EXDATE:20260923T150000Z")))).toEqual(expected);
  });

  it("applies changed, cancelled and deleted days of an all-day series", () => {
    const allDay = (...lines: string[]) => event(["UID:days@example.com", ...lines]);
    const result = parseOutlookIcs(calendar(
      allDay(
        "SUMMARY:On call",
        "DTSTART;VALUE=DATE:20260907",
        "DTEND;VALUE=DATE:20260908",
        "RRULE:FREQ=WEEKLY;COUNT=4;BYDAY=MO",
        "EXDATE;VALUE=DATE:20260928",
      ),
      allDay("SUMMARY:On call", "RECURRENCE-ID;VALUE=DATE:20260914", "STATUS:CANCELLED", "DTSTART;VALUE=DATE:20260914", "DTEND;VALUE=DATE:20260915"),
      allDay("SUMMARY:On call (swap)", "RECURRENCE-ID;VALUE=DATE:20260921", "DTSTART;VALUE=DATE:20260922", "DTEND;VALUE=DATE:20260923"),
    ));
    expect(result.items.map((item) => [item.input.title, item.input.start])).toEqual([
      ["On call", "2026-09-07T05:00:00.000Z"],
      ["On call (swap)", "2026-09-22T05:00:00.000Z"],
    ]);
  });

  it("reads time zone names that contain a colon", () => {
    const zone = 'TZID="(UTC-06:00) Central Time (US & Canada)"';
    expect(starts(calendar(event([
      "UID:exchange@example.com",
      "SUMMARY:Exchange meeting",
      `DTSTART;${zone}:20260824T100000`,
      `DTEND;${zone}:20260824T110000`,
    ])))).toEqual(["2026-08-24T15:00:00.000Z"]);
  });

  it("skips only the event whose time zone is unknown, and says so", () => {
    const at = (uid: string, zone: string) => event([
      `UID:${uid}@example.com`, `SUMMARY:${uid}`, `DTSTART;TZID=${zone}:20260824T100000`, `DTEND;TZID=${zone}:20260824T110000`,
    ]);
    const result = parseOutlookIcs(calendar(
      at("mystery", "Customized Time Zone"), at("arizona", "US Mountain Standard Time"), at("london", "GMT Standard Time"), at("utc", "UTC"),
    ));
    expect(result.items.map((item) => [item.input.title, item.input.start])).toEqual([
      ["london", "2026-08-24T09:00:00.000Z"],
      ["utc", "2026-08-24T10:00:00.000Z"],
      ["arizona", "2026-08-24T17:00:00.000Z"],
    ]);
    expect(result.warnings).toEqual(["Skipped “mystery” because its time zone, Customized Time Zone, is not recognized."]);
  });

  it("keeps backslashes in text and ignores the text of an alarm", () => {
    const [item] = parseOutlookIcs(calendar(event([
      "UID:notes@example.com",
      "SUMMARY:Read \\\\nas\\\\notes\\, then call",
      "DTSTART:20260824T150000Z",
      "DTEND:20260824T160000Z",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Reminder",
      "TRIGGER:-PT15M",
      "END:VALARM",
    ]))).items;
    expect(item?.input.title).toBe("Read \\nas\\notes, then call");
    expect(item?.input.notes).toBe("Outlook ICS UID: notes@example.com");
  });

  it("includes the last day when a series ends on a date without a time", () => {
    const text = calendar(event([
      "UID:until@example.com",
      "SUMMARY:Lecture",
      "DTSTART;TZID=Central Standard Time:20261109T100000",
      "DTEND;TZID=Central Standard Time:20261109T110000",
      "RRULE:FREQ=WEEKLY;UNTIL=20261123;BYDAY=MO",
    ]));
    const until = parseOutlookIcs(text).items[0]?.input.recurrence?.until;
    expect(Date.parse(until!)).toBeGreaterThan(Date.parse("2026-11-23T16:00:00Z"));
    expect(Date.parse(until!)).toBeLessThan(Date.parse("2026-11-24T06:00:00Z"));
  });

  it("repeats an evening UTC series on its local weekday", () => {
    const [item] = parseOutlookIcs(calendar(event([
      "UID:zoom@example.com",
      "SUMMARY:Evening call",
      "DTSTART:20260902T003000Z",
      "DTEND:20260902T013000Z",
      "RRULE:FREQ=WEEKLY;UNTIL=20261001T003000Z;BYDAY=WE,TH",
    ]))).items;
    // Tuesday and Wednesday evening in Dallas.
    expect(item?.input.recurrence?.daysOfWeek).toEqual([2, 3]);
  });

  it("still covers the coming year of an old series without an end", () => {
    const text = calendar(event([
      "UID:standing@example.com",
      "SUMMARY:Standing meeting",
      "DTSTART;TZID=Central Standard Time:20240909T100000",
      "DTEND;TZID=Central Standard Time:20240909T110000",
      "RRULE:FREQ=WEEKLY;BYDAY=MO",
      "EXDATE;TZID=Central Standard Time:20240916T100000",
    ]));
    const result = parseOutlookIcs(text, new Date("2026-12-01T12:00:00Z"));
    const dates = result.items.map((item) => item.input.start.slice(0, 10));
    expect(dates).not.toContain("2024-09-16");
    expect(dates).toContain("2026-12-07");
    expect(dates.at(-1)).toBe("2027-11-29");
    expect(result.warnings).toEqual(["“Standing meeting” has no recurrence end date, so LifeOS imported occurrences for the next year."]);
  });
});
