import { describe, expect, it } from "vitest";
import { formatClockTime, localDayTimestamp } from "./calendar";

describe("calendar preferences", () => {
  it("normalizes local calendar dates to a stable midnight timestamp", () => {
    expect(localDayTimestamp(new Date(2026, 7, 12, 18, 45)))
      .toBe(new Date(2026, 7, 12).getTime());
  });

  it("formats clock values using the selected time format", () => {
    expect(formatClockTime("18:05", "12-hour")).toBe("6:05 PM");
    expect(formatClockTime("18:05", "24-hour")).toBe("18:05");
  });
});
