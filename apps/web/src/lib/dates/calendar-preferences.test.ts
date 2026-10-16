import { describe, expect, it } from "vitest";
import { formatClockTime, getWeekDays, localDayTimestamp } from "./calendar";

describe("calendar preferences", () => {
  it("builds week boards from the configured first weekday", () => {
    const anchor = new Date(2026, 7, 12, 12, 0);
    const mondayWeek = getWeekDays(anchor, 1);
    const sundayWeek = getWeekDays(anchor, 0);

    expect(mondayWeek[0].getDay()).toBe(1);
    expect(mondayWeek[0].getDate()).toBe(10);
    expect(sundayWeek[0].getDay()).toBe(0);
    expect(sundayWeek[0].getDate()).toBe(9);
  });


  it("normalizes local calendar dates to a stable midnight timestamp", () => {
    expect(localDayTimestamp(new Date(2026, 7, 12, 18, 45)))
      .toBe(new Date(2026, 7, 12).getTime());
  });

  it("formats clock values using the selected time format", () => {
    expect(formatClockTime("18:05", "12-hour")).toBe("6:05 PM");
    expect(formatClockTime("18:05", "24-hour")).toBe("18:05");
  });
});
