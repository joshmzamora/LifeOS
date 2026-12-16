import { describe, expect, it } from "vitest";
import { ARAV_PROFILE } from "./arav-profile";
import { JOSH_PROFILE } from "./josh-profile";
import {
  PERSONAL_PROFILE_STORAGE_KEY,
  resolvePersonalProfile,
  type PersonalProfileStorage,
} from "./personal-profile";

function storage(value: string | null): PersonalProfileStorage {
  return {
    getItem(key) {
      return key === PERSONAL_PROFILE_STORAGE_KEY ? value : null;
    },
    setItem() {},
  };
}

describe("personal LifeOS profiles", () => {
  it("honors a saved disabled profile and Josh selection", () => {
    expect(resolvePersonalProfile(storage("none"))).toBeNull();
    expect(resolvePersonalProfile(storage("josh"))?.id).toBe("josh");
  });

  it("honors the selected profile", () => {
    expect(resolvePersonalProfile(storage("arav"))?.id).toBe("arav");
    expect(resolvePersonalProfile(storage("joel"))?.label).toBe("Joel");
    expect(resolvePersonalProfile(storage(" JOEL "))?.label).toBe("Joel");
    expect(resolvePersonalProfile(storage("unknown"))?.id).toBe("josh");
  });

  it("keeps Arav's Fall 2026 class schedule fixed", () => {
    const chemLecture = ARAV_PROFILE.events.find((event) => event.title === "CHEM 1315 · HN1");
    const chemLab = ARAV_PROFILE.events.find((event) => event.title === "CHEM 1115 · HN1");
    const seminar = ARAV_PROFILE.events.find((event) => event.title === "Business Seminar");

    expect(chemLecture?.recurrence?.daysOfWeek).toEqual([1, 3, 5]);
    expect(chemLecture?.start).toBe("2026-08-24T09:00:00-05:00");
    expect(chemLab?.recurrence?.daysOfWeek).toEqual([2]);
    expect(chemLab?.start).toBe("2026-08-25T08:00:00-05:00");
    expect(seminar?.recurrence?.daysOfWeek).toEqual([3]);
    expect(seminar?.start).toBe("2026-08-26T10:00:00-05:00");
    expect(ARAV_PROFILE.events.every((event) => event.schedulingType === "fixed")).toBe(true);
  });

  it("keeps the Fall 2026 UTD schedule in the Josh profile", () => {
    const ecs = JOSH_PROFILE.events.find((event) => event.title.startsWith("ECS 1210"));
    const lit = JOSH_PROFILE.events.find((event) => event.title.startsWith("LIT 1311"));
    const entp = JOSH_PROFILE.events.find((event) => event.title.startsWith("ENTP 4V00.502"));

    expect(ecs?.recurrence?.daysOfWeek).toEqual([1, 3, 5]);
    expect(ecs?.start).toBe("2026-08-24T10:00:00-05:00");
    expect(lit?.recurrence?.daysOfWeek).toEqual([2, 4]);
    expect(lit?.start).toBe("2026-08-25T10:00:00-05:00");
    expect(entp?.recurrence?.daysOfWeek).toEqual([1]);
    expect(entp?.start).toBe("2026-08-24T17:00:00-05:00");
    expect(JOSH_PROFILE.events.every((event) => event.schedulingType === "fixed")).toBe(true);
  });

  it("gives every profile only its classes, and retires what LifeOS once added to Josh's", () => {
    for (const id of ["josh", "joel", "arav"]) {
      const profile = resolvePersonalProfile(storage(id))!;
      expect(profile.routines).toEqual([]);
      expect(profile.events.every((event) => event.category === "UT Dallas")).toBe(true);
    }
    const josh = resolvePersonalProfile(storage("josh"))!;
    expect(josh.retired?.events).toContain("Sleep · target");
    expect(josh.retired?.routines).toHaveLength(22);
    // A retired title must never be added back.
    expect(josh.events.some((event) => josh.retired!.events.includes(event.title))).toBe(false);
  });
});
