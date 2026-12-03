import { describe, expect, it } from "vitest";
import {
  currentTimeTop,
  todayEntryLabels,
  isAllDayLike,
  layoutOverlappingEntries,
  layoutTimedEntry,
  moveCalendarRange,
  resizeCalendarRange,
  snapCalendarMinute,
  weekVisibleWindow,
  WEEK_HOUR_HEIGHT,
} from "./week-calendar-layout";

describe("week calendar layout", () => {
  it("marks active events and the next timed start today, including at a shared boundary", () => {
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
    const entries = [
      { key: "later", start: at(8, 16), end: at(8, 17) },
      { key: "all-day", start: at(8, 0), end: at(9, 0) },
      { key: "ended", start: at(8, 8), end: at(8, 9) },
      { key: "active", start: at(8, 9), end: at(8, 10) },
      { key: "next", start: at(8, 11), end: at(8, 12) },
      { key: "tomorrow", start: at(9, 8), end: at(9, 9) },
    ];
    expect([...todayEntryLabels(entries, at(8, 9))]).toEqual([["active", "Now"], ["next", "Next"]]);
  });

  it("pads the planning window by one hour", () => {
    const window = weekVisibleWindow("08:00", "22:00");
    expect(window.startMinute).toBe(7 * 60);
    expect(window.endMinute).toBe(23 * 60);
    expect(window.hours[0]).toBe(7);
    expect(window.hours.at(-1)).toBe(22);
  });

  it("never extends the visible grid beyond midnight", () => {
    const window = weekVisibleWindow("21:00", "23:30");
    expect(window.endMinute).toBe(24 * 60);
    expect(window.hours.at(-1)).toBe(23);
  });


  it("assigns overlapping entries to stable side-by-side lanes", () => {
    const entries = [
      { key: "a", start: new Date(2026, 7, 19, 9, 0), end: new Date(2026, 7, 19, 10, 0) },
      { key: "b", start: new Date(2026, 7, 19, 9, 30), end: new Date(2026, 7, 19, 10, 30) },
      { key: "c", start: new Date(2026, 7, 19, 10, 30), end: new Date(2026, 7, 19, 11, 0) },
    ];
    const layout = layoutOverlappingEntries(entries);

    expect(layout.map(({ entry, lane, laneCount }) => [entry.key, lane, laneCount])).toEqual([
      ["a", 0, 2],
      ["b", 1, 2],
      ["c", 0, 1],
    ]);
  });

  it("lays timed entries on an hourly pixel grid", () => {
    const window = weekVisibleWindow("08:00", "22:00");
    const start = new Date(2026, 7, 19, 9, 30);
    const end = new Date(2026, 7, 19, 10, 30);
    const layout = layoutTimedEntry(start, end, window);
    expect(layout?.top).toBe(2.5 * WEEK_HOUR_HEIGHT);
    expect(layout?.height).toBe(WEEK_HOUR_HEIGHT);
  });

  it("clips events that begin before the visible window", () => {
    const window = weekVisibleWindow("08:00", "22:00");
    const layout = layoutTimedEntry(new Date(2026, 7, 19, 6, 0), new Date(2026, 7, 19, 8, 0), window);
    expect(layout?.top).toBe(0);
    expect(layout?.startsBeforeWindow).toBe(true);
  });

  it("recognizes all-day-like commitments", () => {
    expect(isAllDayLike(new Date(2026, 7, 19, 0, 0), new Date(2026, 7, 20, 0, 0))).toBe(true);
    expect(isAllDayLike(new Date(2026, 7, 19, 9, 0), new Date(2026, 7, 19, 10, 0))).toBe(false);
  });

  it("places the current-time indicator", () => {
    const window = weekVisibleWindow("08:00", "22:00");
    expect(currentTimeTop(new Date(2026, 7, 19, 8, 0), window)).toBe(WEEK_HOUR_HEIGHT);
  });

  it("snaps direct manipulation to quarter-hour increments", () => {
    expect(snapCalendarMinute(9 * 60 + 7)).toBe(9 * 60);
    expect(snapCalendarMinute(9 * 60 + 8)).toBe(9 * 60 + 15);
  });

  it("moves an event to another day while preserving its duration", () => {
    const window = weekVisibleWindow("08:00", "22:00");
    const moved = moveCalendarRange(
      new Date(2026, 7, 19, 9, 30),
      new Date(2026, 7, 19, 10, 30),
      new Date(2026, 7, 21),
      13 * 60 + 8,
      window,
    );
    expect(moved.start.getDate()).toBe(21);
    expect(moved.start.getHours()).toBe(13);
    expect(moved.start.getMinutes()).toBe(15);
    expect(moved.end.getTime() - moved.start.getTime()).toBe(60 * 60_000);
  });

  it("resizes an event with a fifteen-minute minimum", () => {
    const window = weekVisibleWindow("08:00", "22:00");
    const resized = resizeCalendarRange(new Date(2026, 7, 19, 9, 30), 9 * 60 + 32, window);
    expect(resized.end.getHours()).toBe(9);
    expect(resized.end.getMinutes()).toBe(45);

    const minimum = resizeCalendarRange(new Date(2026, 7, 19, 9, 30), 9 * 60 + 31, window, 30);
    expect(minimum.end.getHours()).toBe(10);
    expect(minimum.end.getMinutes()).toBe(0);
  });
});
