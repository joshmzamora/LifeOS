import { describe, expect, it } from "vitest";
import { activeProfileId } from "./profile-access";

describe("active profile", () => {
  it("reads the chosen profile and is nobody's without one", () => {
    expect(activeProfileId({ getItem: () => "arav" })).toBe("arav");
    expect(activeProfileId({ getItem: () => null })).toBe("none");
    expect(activeProfileId({ getItem: () => { throw new Error("blocked"); } })).toBe("none");
    expect(activeProfileId({ getItem: (key) => key === "lifeos.workspace" ? "old_workspace_1234" : null })).toBe("josh");
  });
});
