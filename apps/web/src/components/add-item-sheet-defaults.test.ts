import { describe, expect, it } from "vitest";
import { defaultEventTimes } from "@/lib/items/item-form-defaults";

describe("event editor defaults", () => {
  it("keeps a date-only quick add on its selected day near midnight", () => {
    const selected = new Date(2026, 8, 23, 0, 0);
    const now = new Date(2026, 8, 23, 23, 48);
    const { start, end } = defaultEventTimes(selected, undefined, now);

    expect([start.getFullYear(), start.getMonth(), start.getDate(), start.getHours(), start.getMinutes()])
      .toEqual([2026, 8, 23, 23, 30]);
    expect(end.getDate()).toBe(24);
    expect([end.getHours(), end.getMinutes()]).toEqual([0, 30]);
  });

  it("uses a calm morning default for another selected day", () => {
    const { start, end } = defaultEventTimes(
      new Date(2026, 8, 28, 0, 0),
      undefined,
      new Date(2026, 8, 23, 14, 12),
    );

    expect([start.getDate(), start.getHours(), start.getMinutes()]).toEqual([28, 9, 0]);
    expect([end.getHours(), end.getMinutes()]).toEqual([10, 0]);
  });

  it("preserves an exact calendar slot", () => {
    const start = new Date(2026, 8, 28, 13, 15);
    const end = new Date(2026, 8, 28, 14, 45);

    expect(defaultEventTimes(start, end, new Date(2026, 8, 23))).toEqual({ start, end });
  });

  it("starts from today when the selected day has already passed", () => {
    const { start } = defaultEventTimes(new Date(2026, 8, 21, 8, 0), undefined, new Date(2026, 8, 23, 14, 12));
    expect([start.getDate(), start.getHours(), start.getMinutes()]).toEqual([23, 14, 30]);
  });
});
