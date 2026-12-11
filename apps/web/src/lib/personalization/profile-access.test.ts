import { describe, expect, it } from "vitest";
import { activeProfileId } from "./profile-access";

describe("active profile", () => {
  it("reads the chosen profile and falls back to Josh", () => {
    expect(activeProfileId({ getItem: () => "arav" })).toBe("arav");
    expect(activeProfileId({ getItem: () => null })).toBe("josh");
    expect(activeProfileId({ getItem: () => { throw new Error("blocked"); } })).toBe("josh");
  });
});
