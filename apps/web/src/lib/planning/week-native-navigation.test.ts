import { describe, expect, it } from "vitest";
import { adjacentCalendarDayTarget, calendarSwipeDirection } from "./week-native-navigation";

describe("native week day navigation", () => {
  it("moves within the visible week", () => {
    expect(adjacentCalendarDayTarget(2, 1)).toEqual({ weekOffset: 0, dayIndex: 3 });
    expect(adjacentCalendarDayTarget(4, -1)).toEqual({ weekOffset: 0, dayIndex: 3 });
  });

  it("crosses week boundaries one adjacent day at a time", () => {
    expect(adjacentCalendarDayTarget(6, 1)).toEqual({ weekOffset: 1, dayIndex: 0 });
    expect(adjacentCalendarDayTarget(0, -1)).toEqual({ weekOffset: -1, dayIndex: 6 });
  });

  it("recognizes deliberate horizontal swipes without stealing vertical scrolling", () => {
    expect(calendarSwipeDirection(-84, 12)).toBe(1);
    expect(calendarSwipeDirection(84, 12)).toBe(-1);
    expect(calendarSwipeDirection(-42, 4)).toBeNull();
    expect(calendarSwipeDirection(-80, 90)).toBeNull();
  });
});
