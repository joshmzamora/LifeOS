import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  MAX_TABS,
  TAB_KEYS,
  type LifeOSPreferences,
  normalizePreferences,
  planningDayHours,
  planningRulesForPreferences,
  PREFERENCES_STORAGE_KEY,
  savePreferences, preferencesFromSync, preferencesToSync, withLook
} from "./preferences";
import { VIBES, vibeOf } from "./vibes";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, next: string) => { values.set(key, next); },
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

  it("starts full weeks on Sunday by default", () => {
    expect(DEFAULT_PREFERENCES.weekStartsOn).toBe(0);
  });

  it("migrates an existing Monday-start calendar to Sunday once", () => {
    const storage = memoryStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({
        ...DEFAULT_PREFERENCES,
        weekStartsOn: 1,
      }),
    });

    expect(loadPreferences(storage).weekStartsOn).toBe(0);

    const mondayPreferences = { ...DEFAULT_PREFERENCES, weekStartsOn: 1 as const };
    savePreferences(storage, mondayPreferences);
    expect(loadPreferences(storage)).toEqual(mondayPreferences);
  });

  it("does not re-run the Sunday migration over an explicitly saved Monday preference", () => {
    const storage = memoryStorage();
    const mondayPreferences = { ...DEFAULT_PREFERENCES, weekStartsOn: 1 as const };

    savePreferences(storage, mondayPreferences);

    expect(loadPreferences(storage)).toEqual(mondayPreferences);
  });

  it("preserves loaded preferences when the migration marker cannot be read", () => {
    const preferences = {
      ...DEFAULT_PREFERENCES,
      weekStartsOn: 1 as const,
      planningDayStart: "06:30",
    };
    const storage = {
      getItem: (key: string) => {
        if (key === PREFERENCES_STORAGE_KEY) return JSON.stringify(preferences);
        throw new Error("marker read blocked");
      },
      setItem: () => { throw new Error("storage blocked"); },
    };

    expect(loadPreferences(storage)).toEqual(preferences);
  });

  it("round-trips editable calendar preferences through storage", () => {
    const storage = memoryStorage();
    const preferences: LifeOSPreferences = {
      ...DEFAULT_PREFERENCES,
      tabs: ["chores", "gym", "tide"],
      startTab: "gym",
      choresLayout: "detailed",
      accent: "pink",
      weekStartsOn: 0,
      planningDayStart: "06:30",
      planningDayEnd: "23:15",
      timeFormat: "24-hour",
    };

    savePreferences(storage, preferences);
    expect(loadPreferences(storage)).toEqual(preferences);
  });

  it("falls back to defaults when preference storage cannot be read", () => {
    const storage = {
      getItem: () => { throw new Error("storage blocked"); },
      setItem: () => { throw new Error("storage blocked"); },
    };

    expect(loadPreferences(storage)).toEqual(DEFAULT_PREFERENCES);
  });

  it("keeps preferences usable when persistence writes are blocked", () => {
    const preferences: LifeOSPreferences = {
      ...DEFAULT_PREFERENCES,
      tabs: ["chores", "gym", "tide"],
      startTab: "gym",
      choresLayout: "detailed",
      accent: "pink",
      weekStartsOn: 1,
      planningDayStart: "06:30",
      planningDayEnd: "23:15",
      timeFormat: "24-hour",
    };
    const storage = {
      getItem: (key: string) => key === PREFERENCES_STORAGE_KEY ? JSON.stringify(preferences) : "true",
      setItem: () => { throw new Error("storage blocked"); },
    };

    expect(() => savePreferences(storage, preferences)).not.toThrow();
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

  it("repairs tabs and layouts saved by another version", () => {
    const load = (saved: unknown) => normalizePreferences(saved);
    expect(load({ timeFormat: "24-hour" })).toEqual({ ...DEFAULT_PREFERENCES, timeFormat: "24-hour" });
    expect(load({ tabs: ["gym", "gym", "inbox", 4, "chores"] }).tabs).toEqual(["gym", "chores"]);
    expect(load({ tabs: [] }).tabs).toEqual(DEFAULT_PREFERENCES.tabs);
    expect(load({ tabs: [...TAB_KEYS] }).tabs).toHaveLength(MAX_TABS);
    expect(load({ startTab: "tide" }).startTab).toBe("tide");
    expect(load({ startTab: "inbox", gymLayout: "huge", accent: "red" })).toMatchObject({ startTab: "calendar", gymLayout: "simple", accent: "pod" });
    expect(load({ lettering: "comic", corners: "sharp", motion: "wild" })).toMatchObject({ lettering: "round", corners: "sharp", motion: "bouncy" });
  });

  it("gives Tide its tab once, and only where the tabs were never changed", () => {
    const before = ["calendar", "gym", "chores", "dining"];
    expect(normalizePreferences({ tabs: before }).tabs).toEqual([...before, "tide"]);
    // Taking it out again sticks, and so do your own arrangement and a hidden Tide.
    expect(normalizePreferences({ ...normalizePreferences({ tabs: before }), tabs: before }).tabs).toEqual(before);
    expect(normalizePreferences({ tabs: ["gym", "calendar", "chores", "dining"] }).tabs).toHaveLength(4);
    expect(normalizePreferences({ tabs: before, tideBar: false }).tabs).toEqual(before);
    // A device on the older version sends its copy without the mark. It can't bring the tab back, or take it away.
    const sent = { ...DEFAULT_PREFERENCES, tabs: before, tideTab: undefined };
    const onto = (tabs: string[]) => {
      const saved = JSON.stringify({ ...DEFAULT_PREFERENCES, tabs });
      return preferencesFromSync(sent, { getItem: () => saved, setItem: () => undefined }).tabs;
    };
    expect(onto(before)).toEqual(before);
    expect(onto([...before, "tide"])).toEqual([...before, "tide"]);
  });

  it("reads a copy from before looks the same way on every device, and leaves a color someone picked", () => {
    const old = (accent: string) => { const copy: Record<string, unknown> = { ...DEFAULT_PREFERENCES, accent }; for (const key of ["lettering", "corners", "motion"]) delete copy[key]; return copy; };
    const load = (value: unknown) => loadPreferences({ getItem: (key) => key === PREFERENCES_STORAGE_KEY ? JSON.stringify(value) : "true", setItem: () => undefined });
    expect(load(old("tab")).accent).toBe("pod");
    expect(load(old("pink")).accent).toBe("pink");
    expect(load({ ...DEFAULT_PREFERENCES, accent: "tab" }).accent).toBe("tab");
    // An older version turned Quiet into "By tab" and dropped the rest.
    const quiet = { ...DEFAULT_PREFERENCES, accent: "ink", lettering: "clean", motion: "calm" } as const;
    expect(withLook(old("tab"), quiet)).toMatchObject({ accent: "ink", lettering: "clean", motion: "calm" });
    expect(withLook(old("blue"), quiet)).toMatchObject({ accent: "blue", lettering: "clean" });
  });

  it("never saves a look nobody chose, so it can't replace one chosen on another device", () => {
    const old: Record<string, unknown> = { ...DEFAULT_PREFERENCES, accent: "tab" };
    for (const key of ["lettering", "corners", "motion"]) delete old[key];
    const device = (saved: unknown) => {
      const values = new Map<string, string>([["lifeos.preferences.sunday-week-start.v1", "true"]]);
      if (saved) values.set(PREFERENCES_STORAGE_KEY, JSON.stringify(saved));
      return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    };
    // A computer that updates after the phone picked Quiet shows Pod, but says so to nobody.
    const computer = device(old);
    expect(loadPreferences(computer).accent).toBe("pod");
    expect(preferencesToSync(computer)).toMatchObject({ accent: "tab" });
    savePreferences(computer, { ...loadPreferences(computer), textSize: "large" });
    expect(preferencesToSync(computer)).toMatchObject({ accent: "tab", textSize: "large" });
    expect(preferencesToSync(computer)).not.toHaveProperty("lettering");
    const phone = device({ ...DEFAULT_PREFERENCES, accent: "ink", lettering: "clean", motion: "calm" });
    expect(preferencesFromSync(preferencesToSync(computer), phone)).toMatchObject({ accent: "ink", lettering: "clean", motion: "calm", textSize: "large" });
    // Neither chose: it stays open. Then a real choice travels, "By tab" included.
    expect(preferencesFromSync(old, device(old))).not.toHaveProperty("lettering");
    savePreferences(computer, { ...loadPreferences(computer), accent: "tab" });
    expect(preferencesToSync(computer)).toMatchObject({ accent: "tab", lettering: "round" });
    expect(preferencesFromSync(preferencesToSync(computer), device(old))).toMatchObject({ accent: "tab", lettering: "round" });
    expect(preferencesToSync(device(null))).not.toHaveProperty("accent");
  });

  it("names the vibe that matches every choice, and none after a change", () => {
    expect(vibeOf(DEFAULT_PREFERENCES)?.id).toBe("pod");
    for (const { id, look } of VIBES) expect(vibeOf(normalizePreferences({ ...DEFAULT_PREFERENCES, ...look }))?.id).toBe(id);
    expect(vibeOf({ ...DEFAULT_PREFERENCES, corners: "sharp" })).toBeUndefined();
  });
});
