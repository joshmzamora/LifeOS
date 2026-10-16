import { describe, expect, it } from "vitest";
import { coursesForProfile } from "./profile-courses";
import { loadComparePreferences, saveComparePreferences } from "./calendar-compare-preferences";
import { createProfileStorage } from "../storage/profile-storage";
import { loadAcademicWorkspace } from "../academics/academic-workspace";
import { getPersonalProfile } from "./personal-profile";
import { JOSH_FALL_2026_CLASS_EVENTS } from "./josh-fall-2026-schedule";

function memory(): Storage {
  const values = new Map<string, string>();
  return { get length() { return values.size; }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: k => { values.delete(k); }, clear: () => values.clear() };
}
describe("profile calendars and courses", () => {
  it("uses each person's class list, retaining Josh's existing course identifiers", () => {
    expect(coursesForProfile("josh").some(course => course.id === "utd-ecs-1210-f26")).toBe(true);
    expect(coursesForProfile("joel").map(course => course.code)).toContain("CHEM 1311");
    expect(coursesForProfile("arav").map(course => course.code)).toContain("CHEM 1315");
    for (const id of ["joel", "arav"]) {
      const state = loadAcademicWorkspace(createProfileStorage(memory(), id));
      expect(state.courses).toEqual(coursesForProfile(id));
      expect(state.courses.every(course => course.id.startsWith(`${id}-`))).toBe(true);
      expect(new Set(state.courses.map(course => course.id)).size).toBe(state.courses.length);
      expect(state.work).toEqual([]);
    }
    expect(coursesForProfile("joel").filter(course => course.code === "BBSU 1100")).toHaveLength(2);
  });
  it("compares the authoritative Josh schedule used by profile bootstrap", () => {
    expect(getPersonalProfile("josh").version).toBe(4);
    expect(getPersonalProfile("josh").events.filter(event => event.category === "UT Dallas")).toEqual(JOSH_FALL_2026_CLASS_EVENTS);
  });
  it("remembers compare choices separately and always includes the active profile first", () => {
    const raw = memory(), josh = createProfileStorage(raw, "josh"), joel = createProfileStorage(raw, "joel");
    saveComparePreferences(josh, ["josh", "arav"], false);
    saveComparePreferences(joel, ["joel", "josh"], true);
    expect(loadComparePreferences(josh, "josh")).toEqual({ profiles: ["josh", "arav"], classesOnly: false });
    expect(loadComparePreferences(joel, "joel")).toEqual({ profiles: ["joel", "josh"], classesOnly: true });
    joel.setItem("lifeos.calendar-compare.v1", JSON.stringify({ profiles: ["arav", "invalid"] }));
    expect(loadComparePreferences(joel, "joel").profiles).toEqual(["joel", "arav"]);
  });
});
