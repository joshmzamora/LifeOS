import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("calendar profile compare restoration", () => {
  it("mounts comparison from Roommates without a hidden calendar launcher", () => {
    const compare = read("./calendar-profile-compare.tsx");
    const roommates = read("./roommates-view.tsx");
    const moduleCss = read("./calendar-profile-compare.module.css");
    const page = read("../app/page.tsx");

    expect(roommates).toContain('import { CalendarProfileCompare } from "@/components/calendar-profile-compare";');
    expect(roommates).toContain("<CalendarProfileCompare />");
    expect(roommates).toContain("lifeos:open-calendar-profile-compare");
    expect(roommates).not.toContain("compareHost");
    expect(roommates).not.toContain('data-week-calendar="true"');

    expect(compare).toContain('lifeos:open-calendar-profile-compare');
    expect(compare).toContain('josh: "Josh"');
    expect(compare).toContain('joel: "Joel"');
    expect(compare).toContain('arav: "Arav"');
    expect(compare).not.toContain("headerActionsHost");
    expect(compare).not.toContain("data-calendar-profile-compare-action");
    expect(moduleCss).not.toContain(".action");
    expect(page).not.toContain("calendar-profile-compare.css");
  });
});
