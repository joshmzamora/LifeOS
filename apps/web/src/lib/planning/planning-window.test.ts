import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { planningWindowForDate } from "./planning-window";

beforeEach(() => { vi.stubEnv("TZ", "America/Chicago"); });
afterEach(() => { vi.unstubAllEnvs(); });

it("covers the whole local day, including when the clocks change", () => {
  expect(planningWindowForDate(new Date("2026-08-10T17:00:00Z"))).toEqual({ start: "2026-08-10T05:00:00.000Z", end: "2026-08-11T05:00:00.000Z" });
  expect(planningWindowForDate(new Date("2027-03-14T17:00:00Z"))).toEqual({ start: "2027-03-14T06:00:00.000Z", end: "2027-03-15T05:00:00.000Z" });
});
