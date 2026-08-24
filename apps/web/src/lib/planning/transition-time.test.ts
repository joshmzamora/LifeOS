import { describe, expect, it } from "vitest";
import { estimateTransition } from "./transition-time";

describe("estimateTransition", () => {
  it("falls back safely when persisted transition durations are non-finite", () => {
    const estimate = estimateTransition("2026-08-24T15:00:00.000Z", {
      minutes: Number.NaN,
      preparationMinutes: Number.POSITIVE_INFINITY,
    });

    expect(estimate).toEqual({
      travelMinutes: 0,
      preparationMinutes: 5,
      totalMinutes: 5,
      leaveBy: "2026-08-24T14:55:00.000Z",
    });
  });

  it("continues clamping finite negative durations to zero", () => {
    const estimate = estimateTransition("2026-08-24T15:00:00.000Z", {
      minutes: -10,
      preparationMinutes: -4,
    });

    expect(estimate.travelMinutes).toBe(0);
    expect(estimate.preparationMinutes).toBe(0);
    expect(estimate.leaveBy).toBe("2026-08-24T15:00:00.000Z");
  });
});
