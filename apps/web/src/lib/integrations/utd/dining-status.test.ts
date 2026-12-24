import { describe, expect, it } from "vitest";
import type { UtdDiningDaySchedule, UtdDiningLocation } from "./dining";
import {
  isDiningServiceWindowOpen,
  reconcileDiningOpenStates,
  scheduledDiningOpenState,
} from "./dining-status";

const SATURDAY: UtdDiningDaySchedule[] = [{
  id: "saturday",
  label: "Saturday, Sep 5",
  items: [
    { area: "Andromeda Hall (RHA)", venue: "Dining Hall West", windows: ["10:30 a.m. – 3:00 p.m.", "4:30 p.m. – 7:30 p.m."], closed: false },
    { area: "Student Union (SU)", venue: "Chick-Fil-A", windows: ["11:00 a.m. – 3:00 p.m."], closed: false },
    { area: "Student Union (SU)", venue: "Starbucks", windows: ["10:00 a.m. – 3:00 p.m."], closed: false },
    { area: "Parking Structure 3 (PS3)", venue: "Taco Bell Cantina", windows: ["11:00 a.m. – 7:00 p.m."], closed: false },
    { area: "Andromeda Hall (RHA)", venue: "Comet Pi", windows: ["3:00 p.m. – 10:00 p.m."], closed: false },
  ],
}];

function location(area: string, venue: string, open = false): UtdDiningLocation {
  return {
    area,
    venue,
    hours: open ? "Open" : "Closed",
    open,
    closingSoon: false,
    boost: false,
    deliveryRobot: false,
    sourceIds: ["dine-on-campus"],
  };
}

describe("UTD dining open-now reconciliation", () => {
  it("evaluates normal and overnight service windows", () => {
    expect(isDiningServiceWindowOpen("10:30 a.m. – 3:00 p.m.", 11 * 60 + 35)).toBe(true);
    expect(isDiningServiceWindowOpen("3:00 p.m. – 10:00 p.m.", 11 * 60 + 35)).toBe(false);
    expect(isDiningServiceWindowOpen("11:00 p.m. – 1:00 a.m.", 23 * 60 + 30)).toBe(true);
    expect(isDiningServiceWindowOpen("11:00 p.m. – 1:00 a.m.", 30)).toBe(true);
  });

  it("uses the Dallas clock and the published Saturday windows", () => {
    const now = new Date("2026-09-05T16:35:00Z"); // 11:35 a.m. CDT
    expect(scheduledDiningOpenState(location("Student Union (SU)", "Chick-Fil-A"), SATURDAY, now)).toBe(true);
    expect(scheduledDiningOpenState(location("Student Union (SU)", "Starbucks"), SATURDAY, now)).toBe(true);
    expect(scheduledDiningOpenState(location("Parking Structure 3 (PS3)", "Taco Bell Cantina"), SATURDAY, now)).toBe(true);
    expect(scheduledDiningOpenState(location("Andromeda Hall (RHA)", "Dining Hall West"), SATURDAY, now)).toBe(true);
    expect(scheduledDiningOpenState(location("Andromeda Hall (RHA)", "Comet Pi"), SATURDAY, now)).toBe(false);
  });

  it("does not let a blanket false live status override an active official service window", () => {
    const now = new Date("2026-09-05T16:35:00Z");
    const locations = [
      location("Student Union (SU)", "Chick-Fil-A", false),
      location("Student Union (SU)", "Starbucks", false),
      location("Parking Structure 3 (PS3)", "Taco Bell Cantina", false),
      location("Andromeda Hall (RHA)", "Dining Hall West", false),
      location("Andromeda Hall (RHA)", "Comet Pi", false),
    ];

    const reconciled = reconcileDiningOpenStates(locations, SATURDAY, now);
    expect(reconciled.map((item) => [item.venue, item.open])).toEqual([
      ["Chick-Fil-A", true],
      ["Starbucks", true],
      ["Taco Bell Cantina", true],
      ["Dining Hall West", true],
      ["Comet Pi", false],
    ]);
    expect(reconciled.find((item) => item.venue === "Dining Hall West")?.hours).toBe("10:30 a.m. – 3:00 p.m. · 4:30 p.m. – 7:30 p.m.");
  });

  it("uses the previous day's overnight hours after midnight without opening tonight's window early", () => {
    const overnight: UtdDiningDaySchedule[] = [
      { id: "saturday", label: "Saturday", items: [
        { area: "Student Union (SU)", venue: "Late Cafe", windows: ["11:00 p.m. – 1:00 a.m."], closed: false },
      ] },
      { id: "sunday", label: "Sunday", items: [
        { area: "Student Union (SU)", venue: "Late Cafe", windows: ["10:00 p.m. – 2:00 a.m."], closed: false },
      ] },
    ];
    const cafe = location("Student Union (SU)", "Late Cafe");
    expect(scheduledDiningOpenState(cafe, overnight, new Date("2026-09-06T04:30:00Z"))).toBe(true); // Sat 11:30 p.m. Dallas
    expect(scheduledDiningOpenState(cafe, overnight, new Date("2026-09-06T05:30:00Z"))).toBe(true); // Sun 12:30 a.m. Dallas
    expect(scheduledDiningOpenState(cafe, overnight, new Date("2026-09-06T07:00:00Z"))).toBe(false); // Sun 2 a.m. Dallas
    expect(scheduledDiningOpenState(cafe, overnight, new Date("2026-09-07T04:30:00Z"))).toBe(true); // Sun 11:30 p.m. Dallas

    const [reconciled] = reconcileDiningOpenStates([cafe], overnight, new Date("2026-09-06T05:30:00Z"));
    expect(reconciled.open).toBe(true);
    expect(reconciled.hours).toBe("11:00 p.m. – 1:00 a.m.");
  });

  it("does not infer early-morning opening from today's evening-only overnight window", () => {
    const schedule: UtdDiningDaySchedule[] = [{
      id: "sunday", label: "Sunday", items: [
        { area: "Student Union (SU)", venue: "Late Cafe", windows: ["10:00 p.m. – 2:00 a.m."], closed: false },
      ],
    }];
    expect(scheduledDiningOpenState(
      location("Student Union (SU)", "Late Cafe"), schedule, new Date("2026-09-06T05:30:00Z"),
    )).toBe(false);
  });

  it("says only Closed when the schedule closes a place all day, unless it is open right now", () => {
    const schedule: UtdDiningDaySchedule[] = [{ id: "saturday", label: "Saturday", items: [
      { area: "Student Union (SU)", venue: "Crave", windows: [], closed: true },
      { area: "Student Union (SU)", venue: "Tea Co", windows: [], closed: true },
    ] }];
    const [crave, tea] = reconcileDiningOpenStates([
      { ...location("Student Union (SU)", "Crave", false), hours: "Closed. Opens Jan 19 at 11:00am." },
      { ...location("Student Union (SU)", "Tea Co", true), hours: "Open. Closes at 3:00pm." },
    ], schedule, new Date("2026-09-05T16:35:00Z"));
    expect(crave).toMatchObject({ open: false, hours: "Closed" });
    expect(tea).toMatchObject({ open: true, hours: "Open. Closes at 3:00pm." });
  });

  it("keeps a positive live status even if the normal schedule is currently closed", () => {
    const now = new Date("2026-09-05T16:35:00Z");
    const [cometPi] = reconcileDiningOpenStates([
      location("Andromeda Hall (RHA)", "Comet Pi", true),
    ], SATURDAY, now);
    expect(cometPi.open).toBe(true);
  });
});
