import { describe, expect, it } from "vitest";
import {
  activeProfileId,
  isBasicProfile,
  isViewAllowedForProfile,
  resolveRestrictedView,
} from "./profile-access";

function storageWithProfile(value: string | null): Pick<Storage, "getItem"> {
  return { getItem: (key: string) => (key === "lifeos.personal-profile.v1" ? value : null) };
}

describe("profile-access restricted shell", () => {
  it("treats only Joel and Arav as basic profiles", () => {
    expect(isBasicProfile("joel")).toBe(true);
    expect(isBasicProfile("arav")).toBe(true);
    expect(isBasicProfile("josh")).toBe(false);
    expect(isBasicProfile("none")).toBe(false);
    expect(isBasicProfile(null)).toBe(false);
    expect(isBasicProfile(undefined)).toBe(false);
    expect(isViewAllowedForProfile("joel", "upcoming")).toBe(true);
    expect(isViewAllowedForProfile("joel", "utd", "dining")).toBe(true);
    expect(isViewAllowedForProfile("joel", "roommates")).toBe(true);
  });

  it("leaves Josh routes untouched, including Week, To Do and Hours", () => {
    expect(resolveRestrictedView("josh", "week")).toEqual({ view: "week", utdSection: undefined });
    expect(resolveRestrictedView("josh", "todo")).toEqual({ view: "todo", utdSection: undefined });
    expect(resolveRestrictedView("josh", "utd", "hours")).toEqual({ view: "utd", utdSection: "hours" });
    expect(resolveRestrictedView("josh", "settings")).toEqual({ view: "settings", utdSection: undefined });
    expect(isViewAllowedForProfile("josh", "more")).toBe(true);
  });

  it("redirects basic profiles away from Week, To Do, More and Settings", () => {
    for (const profileId of ["joel", "arav"]) {
      expect(resolveRestrictedView(profileId, "week")).toEqual({ view: "upcoming" });
      expect(resolveRestrictedView(profileId, "todo")).toEqual({ view: "upcoming" });
      expect(resolveRestrictedView(profileId, "more")).toEqual({ view: "upcoming" });
      expect(resolveRestrictedView(profileId, "settings")).toEqual({ view: "upcoming" });
      expect(isViewAllowedForProfile(profileId, "todo")).toBe(false);
      expect(isViewAllowedForProfile(profileId, "week")).toBe(false);
    }
  });

  it("keeps basic Calendar, Chores, Gym and Dining routes", () => {
    expect(resolveRestrictedView("joel", "upcoming")).toEqual({ view: "upcoming" });
    expect(resolveRestrictedView("arav", "roommates")).toEqual({ view: "roommates" });
    expect(resolveRestrictedView("joel", "utd", "gym")).toEqual({ view: "utd", utdSection: "gym" });
    expect(resolveRestrictedView("arav", "utd", "dining")).toEqual({ view: "utd", utdSection: "dining" });
    expect(isViewAllowedForProfile("joel", "utd", "gym")).toBe(true);
    expect(isViewAllowedForProfile("arav", "roommates")).toBe(true);
  });

  it("sends basic Campus hours requests to Dining", () => {
    expect(resolveRestrictedView("joel", "utd", "hours")).toEqual({ view: "utd", utdSection: "dining" });
    expect(resolveRestrictedView("arav", "utd")).toEqual({ view: "utd", utdSection: "dining" });
    expect(isViewAllowedForProfile("joel", "utd", "hours")).toBe(false);
  });

  it("resolves the active profile id from storage with a Josh default", () => {
    expect(activeProfileId(storageWithProfile("joel"))).toBe("joel");
    expect(activeProfileId(storageWithProfile(" ARAV "))).toBe("arav");
    expect(activeProfileId(storageWithProfile(null))).toBe("josh");
    expect(activeProfileId(storageWithProfile("none"))).toBe("josh");
  });
});
