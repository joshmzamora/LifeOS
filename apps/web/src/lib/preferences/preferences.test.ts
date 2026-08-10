import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  normalizePreferences,
  planningDayHours,
  planningRulesForPreferences,
  savePreferences,
} from "./preferences";

function memoryStorage(initial: string | null = null) {
  let value = initial;
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => { value = next; },
  };
}

describe("LifeOS preferences", () => {
  it("normalizes invalid persisted values back to stable defaults", () => {
    expect(normalizePreferences({
      weekStartsOn: 4,
      planningDayStart: "99:00",
      planningDayEnd: "later",
      timeFormat: "military",
    })).toEqual(DEFAULT_PREFERENCES);
  });

  it("round-trips editable calendar preferences through storage", () => {
    const storage = memoryStorage();
    const preferences = {
      weekStartsOn: 0 as const,
      planningDayStart: "06:30",
      planningDayEnd: "23:15",
      timeFormat: "24-hour" as const,
    };

    savePreferences(storage, preferences);
    expect(loadPreferences(storage)).toEqual(preferences);
  });

  it("maps planning-day preferences to scheduler rules", () => {
    const preferences = { ...DEFAULT_PREFERENCES, planningDayStart: "08:15", planningDayEnd: "17:45" };
    expect(planningRulesForPreferences(preferences)).toEqual({
      dayStartsAt: "08:15",
      dayEndsAt: "17:45",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
    expect(planningDayHours(preferences)).toBe(9.5);
  });

  it("supports planning windows that cross midnight", () => {
    expect(planningDayHours({
      ...DEFAULT_PREFERENCES,
      planningDayStart: "22:00",
      planningDayEnd: "06:00",
    })).toBe(8);
  });
});
