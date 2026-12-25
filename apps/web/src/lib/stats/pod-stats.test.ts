import { describe, expect, it } from "vitest";
import { BATCH_DAYS, KEPT_DAYS, addDays, foldDays, mondayOf, parseStatsChange, periodStart, unopened, type PodStats } from "./pod-stats";
import { AWAY_MS, isVisit } from "./visits";

const TODAY = "2027-01-20";
const batch = (days: unknown, more = {}) => ({ kind: "count", id: "0123456789abcdef", round: 0, days, ...more });

describe("what counts as opening a screen", () => {
  const last = { screen: "gym", at: 1_000_000 } as const;
  it("counts going to another screen, and coming back after a while", () => {
    expect(isVisit(last, "tide", last.at + 5_000, true)).toBe(true);
    expect(isVisit(last, "gym", last.at + AWAY_MS, false)).toBe(true);
    expect(isVisit(undefined, "calendar", last.at, false)).toBe(true);
  });
  it("doesn't count what Pod reopens by itself, or a screen that was never left", () => {
    expect(isVisit(last, "gym", last.at + 5_000, false)).toBe(false);
    expect(isVisit(last, "calendar", last.at + AWAY_MS - 1, false)).toBe(false);
    expect(isVisit(last, "gym", last.at + 5_000, true)).toBe(false);
    // The phone's clock went back.
    expect(isVisit(last, "gym", 0, false)).toBe(false);
  });
});

describe("what can be saved", () => {
  it("keeps names from the list and leaves out others", () => {
    expect(parseStatsChange(batch({ [TODAY]: { gym: 2, "set-log": 5, "buy milk": 1, constructor: 1, toString: 1 } }), TODAY)).toEqual(batch({ [TODAY]: { gym: 2, "set-log": 5 } }));
    expect(parseStatsChange(batch({ [TODAY]: { "buy milk": 1 } }), TODAY)).toBeNull();
  });
  it("leaves out days that are too old or still to come", () => {
    const kept = [addDays(TODAY, -KEPT_DAYS), addDays(TODAY, 1)];
    const days = Object.fromEntries([addDays(TODAY, -KEPT_DAYS - 1), ...kept, addDays(TODAY, 2)].map((day) => [day, { gym: 1 }]));
    expect(Object.keys((parseStatsChange(batch(days), TODAY) as { days: object }).days)).toEqual(kept);
  });
  it.each([
    null, [], "count", { kind: "other" }, batch(null), batch([]), batch({ [TODAY]: null }), batch({ [TODAY]: { gym: "2" } }),
    ...[0, -1, 1.5, 501, Infinity, null].map((count) => batch({ [TODAY]: { gym: count } })),
    batch({ "2027-02-31": { gym: 1 } }), batch({ today: { gym: 1 } }), batch({ [`${TODAY}T10:00`]: { gym: 1 } }),
    batch({ [TODAY]: { gym: 1 } }, { id: "short" }), batch({ [TODAY]: { gym: 1 } }, { id: "a b c d e f g h i j" }), batch({ [TODAY]: { gym: 1 } }, { round: -1 }),
    batch(Object.fromEntries(Array.from({ length: BATCH_DAYS + 1 }, (_, index) => [addDays(TODAY, -index), { gym: 1 }]))),
  ])("refuses %j", (value) => { expect(parseStatsChange(value, TODAY)).toBeNull(); });
  it("takes nothing along with a choice", () => {
    expect(parseStatsChange({ kind: "off", note: "text" }, TODAY)).toEqual({ kind: "off" });
  });
});

describe("folding days", () => {
  it("starts weeks on Monday", () => {
    expect([mondayOf("2027-01-18"), mondayOf("2027-01-24"), mondayOf("2027-01-01")]).toEqual(["2027-01-18", "2027-01-18", "2026-12-28"]);
    expect([periodStart("week", TODAY), periodStart("month", TODAY)]).toEqual(["2027-01-18", "2026-12-28"]);
  });
  it("adds up only the period, most used first", () => {
    const days = { "2027-01-10": { gym: 9 }, "2027-01-18": { gym: 1, tide: 2 }, "2027-01-20": { gym: 3, "set-log": 12, retired: 4 } };
    expect(foldDays(days as never, "2027-01-18", TODAY)).toEqual({
      screens: [{ name: "gym", count: 4 }, { name: "tide", count: 2 }], uses: [{ name: "set-log", count: 12 }], used: ["2027-01-18", "2027-01-20"],
    });
  });
});

describe("nobody has opened these", () => {
  const person = (since: string, counting = true) => ({ since, counting, round: 0, days: {} });
  const stats = (people: PodStats["people"], used: PodStats["used"] = ["gym"]): PodStats => ({ people, used });
  it("says nothing before two weeks of counting", () => {
    expect(unopened(stats({ josh: person("2027-01-07") }), TODAY)).toMatchObject({ since: "2027-01-07", ready: false });
    const later = unopened(stats({ josh: person("2027-01-06"), joel: person("2027-01-19") }), TODAY);
    expect(later).toMatchObject({ since: "2027-01-06", ready: true });
    expect(later.screens).toContain("tide");
    expect(later.screens).not.toContain("gym");
  });
  it("never claims more than the days it kept, and waits for someone to be counted", () => {
    expect(unopened(stats({ josh: person("2026-01-01") }), TODAY).since).toBe(addDays(TODAY, -KEPT_DAYS));
    expect(unopened(stats({ josh: person("2026-12-25", false) }), TODAY)).toMatchObject({ since: null, ready: false });
  });
});
