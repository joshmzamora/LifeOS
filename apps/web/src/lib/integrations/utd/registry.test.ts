import { describe, expect, it } from "vitest";
import { UTD_INTEGRATIONS } from "./registry";

describe("UTD integration registry", () => {
  it("keeps integration identifiers unique", () => {
    const ids = UTD_INTEGRATIONS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("keeps NetID systems out of the live public feed", () => {
    const protectedSystems = UTD_INTEGRATIONS.filter((item) => item.availability === "requires-netid");
    expect(protectedSystems.map((item) => item.id)).toEqual(expect.arrayContaining([
      "canvas",
      "orion",
      "polaris",
      "12twenty",
      "myhousing",
      "health-portal",
    ]));
    expect(protectedSystems.every((item) => item.kind === "portal")).toBe(true);
  });

  it("has a classifier for every live event source", () => {
    expect(UTD_INTEGRATIONS
      .filter((item) => item.kind === "events" && item.availability === "live")
      .every((item) => Boolean(item.eventClassifier))).toBe(true);
  });
});
