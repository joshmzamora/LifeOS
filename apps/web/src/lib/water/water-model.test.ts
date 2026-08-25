import { describe, expect, it } from "vitest";
import {
  addWater,
  defaultWaterState,
  isWaterState,
  localWaterDate,
  undoLastWaterEntry,
  waterStreak,
  waterTotalForDate,
} from "./water-model";

describe("water tracking", () => {
  it("starts with an 80 oz daily goal", () => {
    const state = defaultWaterState();
    expect(state.goalOz).toBe(80);
    expect(state.entries).toEqual([]);
  });

  it("totals entries only for the selected local day", () => {
    const tuesday = new Date(2026, 7, 25, 12, 0, 0);
    const wednesday = new Date(2026, 7, 26, 12, 0, 0);
    let state = defaultWaterState();
    state = addWater(state, 16, tuesday);
    state = addWater(state, 24, tuesday);
    state = addWater(state, 8, wednesday);

    expect(waterTotalForDate(state, tuesday)).toBe(40);
    expect(waterTotalForDate(state, wednesday)).toBe(8);
    expect(state.entries[0].localDate).toBe(localWaterDate(tuesday));
  });

  it("undoes only the most recent entry for the requested day", () => {
    const tuesday = new Date(2026, 7, 25, 12, 0, 0);
    const wednesday = new Date(2026, 7, 26, 12, 0, 0);
    let state = defaultWaterState();
    state = addWater(state, 8, tuesday);
    state = addWater(state, 16, wednesday);
    state = addWater(state, 24, tuesday);

    const undone = undoLastWaterEntry(state, tuesday);
    expect(waterTotalForDate(undone, tuesday)).toBe(8);
    expect(waterTotalForDate(undone, wednesday)).toBe(16);
  });

  it("counts consecutive completed daily goals", () => {
    const sunday = new Date(2026, 7, 23, 12, 0, 0);
    const monday = new Date(2026, 7, 24, 12, 0, 0);
    const tuesday = new Date(2026, 7, 25, 12, 0, 0);
    let state = defaultWaterState();
    state = addWater(state, 80, sunday);
    state = addWater(state, 80, monday);
    state = addWater(state, 80, tuesday);

    expect(waterStreak(state, tuesday)).toBe(3);
  });

  it("rejects malformed synced payloads", () => {
    expect(isWaterState({ version: 1, goalOz: 80, entries: [] })).toBe(true);
    expect(isWaterState({ version: 1, goalOz: 0, entries: [] })).toBe(false);
    expect(isWaterState({ version: 1, goalOz: 80, entries: [{ amountOz: -8 }] })).toBe(false);
  });
});
