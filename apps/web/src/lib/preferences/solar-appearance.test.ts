import { describe, expect, it } from "vitest";
import { dallasSolarTheme } from "./solar-appearance";

describe("Dallas automatic sunset appearance", () => {
  it("switches correctly around October sunrise and sunset", () => {
    expect(dallasSolarTheme(new Date("2026-10-17T11:00:00Z"))).toBe("dark");
    expect(dallasSolarTheme(new Date("2026-10-17T20:00:00Z"))).toBe("light");
    expect(dallasSolarTheme(new Date("2026-10-18T00:00:00Z"))).toBe("dark");
  });
  it("handles a summer sunset on the next UTC day", () => {
    expect(dallasSolarTheme(new Date("2026-06-22T01:10:00Z"))).toBe("light");
    expect(dallasSolarTheme(new Date("2026-06-22T02:00:00Z"))).toBe("dark");
  });
  it("handles winter standard time", () => {
    expect(dallasSolarTheme(new Date("2026-12-21T13:00:00Z"))).toBe("dark");
    expect(dallasSolarTheme(new Date("2026-12-21T23:00:00Z"))).toBe("light");
    expect(dallasSolarTheme(new Date("2026-12-22T00:00:00Z"))).toBe("dark");
  });
  it("keeps to Dallas days through both clock changes", () => {
    const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" });
    const wrong: string[] = [];
    for (let time = Date.UTC(2026, 0, 1); time < Date.UTC(2028, 0, 1); time += 31 * 60_000) {
      const now = new Date(time);
      const clock = Number(hour.format(now));
      const theme = dallasSolarTheme(now);
      // Dallas never sees the sun up before 6 or after 9 PM, nor down between 8 AM and 5 PM.
      if ((clock < 6 || clock >= 21) && theme !== "dark" || clock >= 8 && clock < 17 && theme !== "light") wrong.push(now.toISOString());
    }
    expect(wrong).toEqual([]);
  });
});
