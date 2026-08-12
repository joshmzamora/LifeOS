import { describe, expect, it } from "vitest";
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
  it("can turn the Josh layer off without changing shared LifeOS data", () => {
    expect(resolvePersonalProfile(storage("none"))).toBeNull();
    expect(resolvePersonalProfile(storage("josh"))?.id).toBe("josh");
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

  it("includes meals, study, lifting, cardio, and weekly planning as normal routines", () => {
    const titles = JOSH_PROFILE.routines.map((routine) => routine.title);
    expect(titles).toEqual(expect.arrayContaining([
      "Lunch",
      "Dinner",
      "Engineering study · MWF",
      "Engineering study · Tue/Thu",
      "Gym · Upper A",
      "Gym · Lower A",
      "Gym · Upper B",
      "Gym · Lower B",
      "Cardio / recovery",
      "Weekly review + plan",
    ]));
  });
});
