import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import { buildChoreNotes, choresForToday, dayAhead, firstChoreDue, nextChoreDue, nextOccurrenceOf, todayNote, type ChoreFrequency } from "./chore-model";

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

describe("private chores, day by day", () => {
  // A Wednesday afternoon.
  const now = new Date(2026, 11, 23, 15);
  const chore = (id: string, inDays: number | null, more: Partial<Task> & { frequency?: ChoreFrequency } = {}): Task => {
    const { frequency = "weekly", ...rest } = more;
    return {
      id, title: id, completed: false, priority: "normal", schedulingType: "flexible", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
      due: inDays === null ? undefined : new Date(2026, 11, 23 + inDays, 20).toISOString(),
      notes: buildChoreNotes({ scope: "personal", frequency, assignee: "josh" }), ...rest,
    };
  };

  it("shows only what is for today, and keeps the next round for later", () => {
    const doneToday = chore("laundry", 0, { completed: true, completedAt: new Date(2026, 11, 23, 14).toISOString() });
    const doneYesterday = chore("old", -1, { completed: true, completedAt: new Date(2026, 11, 22, 14).toISOString() });
    const { today, later } = choresForToday([chore("in a week", 7), doneToday, doneYesterday, chore("tomorrow", 1), chore("missed", -2), chore("today", 0), chore("whenever", null)], now);
    expect(today.map(({ id }) => id)).toEqual(["whenever", "missed", "today", "laundry"]);
    expect(later.map(({ id }) => id)).toEqual(["tomorrow", "in a week"]);
  });

  it("names days the way people do", () => {
    expect([1, 3, 6, 7, 20].map((days) => dayAhead(chore("x", days), now))).toEqual(["Tomorrow", "Saturday", "Tuesday", "Dec 30", "Jan 12"]);
    expect([0, -1, -3, -9].map((days) => todayNote(chore("x", days), now))).toEqual(["Weekly", "Since yesterday", "Since Sunday", "Since Dec 14"]);
    expect(todayNote(chore("x", -5, { frequency: "daily" }), now)).toBe("Daily");
    expect(todayNote(chore("x", 0, { frequency: "once" }), now)).toBe("");
  });

  it("starts a new chore today, even late in the evening", () => {
    expect(day(firstChoreDue(now))).toEqual([2026, 12, 23, 20]);
    expect(day(firstChoreDue(new Date(2026, 11, 23, 22, 30)))).toEqual([2026, 12, 23, 23]);
  });

  it("finds the round that finishing a chore added, and only that one", () => {
    const done = chore("trash", -1, { completed: true, completedAt: new Date(2026, 11, 23, 14).toISOString() });
    const next = { ...chore("next", 7), title: "trash" };
    expect(nextOccurrenceOf(done, [done, { ...chore("other", 6), title: "trash" }, next])?.id).toBe("next");
    expect(nextOccurrenceOf(done, [done, chore("sweep", 7)])).toBeUndefined();
    // Done two days early, it keeps its day.
    const early = { ...done, due: chore("x", 2).due };
    expect(nextOccurrenceOf(early, [early, next, { ...chore("kept", 9), title: "trash" }])?.id).toBe("kept");
  });
});
