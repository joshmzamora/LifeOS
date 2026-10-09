import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readCalendarProfileCompareSource(): string {
  return [
    "./calendar-profile-compare.tsx",
    "../lib/hooks/use-calendar-profile-compare.ts",
    "../lib/planning/calendar-profile-compare-data.ts",
  ].map(read).join("\n");
}

describe("calendar profile compare restoration", () => {
  it("mounts comparison from Roommates without a hidden calendar launcher", () => {
    const compare = readCalendarProfileCompareSource();
    const roommates = read("./roommates-view.tsx");
    const moduleCss = read("../app/lifeos.css");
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
    expect(moduleCss).not.toContain(".calendar-profile-compare_action");
    expect(page).not.toContain("calendar-profile-compare.css");
  });
});
