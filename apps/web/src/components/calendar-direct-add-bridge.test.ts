import { describe, expect, it } from "vitest";
import { quickAddProposalMatchesTitle } from "./calendar-direct-add-bridge";

describe("calendar quick-add proposal ownership", () => {
  it("matches the submitted event title in the proposal", () => {
    expect(quickAddProposalMatchesTitle("Organic Chemistry", ["Organic Chemistry"])).toBe(true);
  });

  it("normalizes harmless casing and whitespace differences", () => {
    expect(quickAddProposalMatchesTitle("  Organic   Chemistry ", ["organic chemistry"])).toBe(true);
  });

  it("does not claim an unrelated proposal", () => {
    expect(quickAddProposalMatchesTitle("Organic Chemistry", ["Submit scholarship", "Gym"])).toBe(false);
  });
});
