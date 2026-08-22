import { describe, expect, it } from "vitest";
import { classifyGap } from "./gap-intelligence";

describe("classifyGap", () => {
  it("does not add a travel penalty when the same location differs only by formatting", () => {
    const result = classifyGap({
      start: "2026-08-24T14:00:00.000Z",
      end: "2026-08-24T14:35:00.000Z",
      minutes: 35,
      beforeLocation: " ECSS   2.312 ",
      afterLocation: "ecss 2.312",
      highPriorityWorkMinutes: 30,
    });

    expect(result.use).toBe("study");
    expect(result.usableMinutes).toBe(30);
  });

  it("keeps the larger transition buffer for genuinely different locations", () => {
    const result = classifyGap({
      start: "2026-08-24T14:00:00.000Z",
      end: "2026-08-24T14:35:00.000Z",
      minutes: 35,
      beforeLocation: "ECSS 2.312",
      afterLocation: "JSOM 1.118",
      highPriorityWorkMinutes: 30,
    });

    expect(result.use).toBe("quick-task");
    expect(result.usableMinutes).toBe(20);
  });
});
