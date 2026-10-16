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

  it("keeps a positive live status even if the normal schedule is currently closed", () => {
    const now = new Date("2026-09-05T16:35:00Z");
    const [cometPi] = reconcileDiningOpenStates([
      location("Andromeda Hall (RHA)", "Comet Pi", true),
    ], SATURDAY, now);
    expect(cometPi.open).toBe(true);
  });
});
