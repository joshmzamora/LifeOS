import { describe, expect, it } from "vitest";
import {
  adjacentCalendarDayTarget,
  calendarSwipeDirection,
  layoutCalendarOverlaps,
} from "./week-native-navigation";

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

  it("gives overlapping entries side-by-side lanes", () => {
    const layout = layoutCalendarOverlaps([
      { value: "a", start: 9 * 60, end: 10 * 60 },
      { value: "b", start: 9 * 60 + 30, end: 10 * 60 + 30 },
      { value: "c", start: 10 * 60 + 30, end: 11 * 60 },
    ]);
    expect(layout.find((item) => item.value === "a")).toMatchObject({ lane: 0, laneCount: 2 });
    expect(layout.find((item) => item.value === "b")).toMatchObject({ lane: 1, laneCount: 2 });
    expect(layout.find((item) => item.value === "c")).toMatchObject({ lane: 0, laneCount: 1 });
  });

  it("keeps a long overlap cluster at the required lane count", () => {
    const layout = layoutCalendarOverlaps([
      { value: "a", start: 540, end: 720 },
      { value: "b", start: 570, end: 600 },
      { value: "c", start: 600, end: 660 },
    ]);
    expect(layout.map((item) => [item.value, item.lane, item.laneCount])).toEqual([
      ["a", 0, 2],
      ["b", 1, 2],
      ["c", 1, 2],
    ]);
  });

  it("treats back-to-back entries as non-overlapping", () => {
    const layout = layoutCalendarOverlaps([
      { value: "a", start: 540, end: 600 },
      { value: "b", start: 600, end: 660 },
    ]);
    expect(layout.every((item) => item.laneCount === 1 && item.lane === 0)).toBe(true);
  });
});
