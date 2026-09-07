import { describe, expect, it } from "vitest";
import { matchesCampusPlace } from "./place-search";

describe("campus place search", () => {
  it("finds common abbreviations and ignores case and punctuation", () => {
    expect(matchesCampusPlace("DHW", "Dining Hall West dining")).toBe(true);
    expect(matchesCampusPlace("rcw", "Rec Center West recreation")).toBe(true);
    expect(matchesCampusPlace("gym", "Activity Center recreation")).toBe(true);
    expect(matchesCampusPlace("library", "Eugene McDermott Library")).toBe(true);
    expect(matchesCampusPlace("starbucks", "Student Union Starbucks")).toBe(true);
    expect(matchesCampusPlace("", "Any place")).toBe(true);
    expect(matchesCampusPlace("DHW", "Starbucks")).toBe(false);
  });
});
