import { describe, expect, it } from "vitest";
import { nextChoreDue } from "./chore-model";

const day = (iso: string) => {
  const date = new Date(iso);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours()];
};

describe("next custom chore due date", () => {
  it("keeps a month-end chore inside the next month", () => {
    expect(day(nextChoreDue("monthly", new Date(2027, 0, 31, 9)))).toEqual([2027, 2, 28, 20]);
    expect(day(nextChoreDue("monthly", new Date(2027, 2, 31, 9)))).toEqual([2027, 4, 30, 20]);
    expect(day(nextChoreDue("monthly", new Date(2028, 0, 30, 9)))).toEqual([2028, 2, 29, 20]);
    expect(day(nextChoreDue("monthly", new Date(2026, 11, 15, 9)))).toEqual([2027, 1, 15, 20]);
  });

  it("stays at 8 PM local across daylight-saving changes and year end", () => {
    expect(day(nextChoreDue("weekly", new Date(2027, 2, 10, 23)))).toEqual([2027, 3, 17, 20]);
    expect(day(nextChoreDue("biweekly", new Date(2026, 9, 25, 1)))).toEqual([2026, 11, 8, 20]);
    expect(day(nextChoreDue("daily", new Date(2026, 11, 31, 22)))).toEqual([2027, 1, 1, 20]);
  });
});
