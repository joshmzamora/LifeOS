import { describe, expect, it } from "vitest";
import { currentTimeTop, isAllDayLike, layoutTimedEntry, weekVisibleWindow, WEEK_HOUR_HEIGHT } from "./week-calendar-layout";

describe("week calendar layout", () => {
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
});
