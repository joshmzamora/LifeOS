import { describe, expect, it } from "vitest";
import { displayDate } from "./display-date";

describe("calendar day labels", () => {
  it("uses calendar dates even across month and year boundaries", () => {
    const now = new Date(2026, 11, 31, 23, 59);
    expect(displayDate(new Date(2026, 11, 31, 0), now)).toBe("Today");
    expect(displayDate(new Date(2027, 0, 1, 23), now)).toBe("Tomorrow");
    expect(displayDate(new Date(2027, 0, 2), now)).toBe("Jan 2, 2027");
  });
  it("uses short dates and handles invalid dates", () => {
    expect(displayDate(new Date(2026, 8, 12), new Date(2026, 8, 7))).toBe("Sep 12");
    expect(displayDate(new Date("bad"))).toBe("Date unavailable");
  });
});
