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
});
