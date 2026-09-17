import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("calendar profile compare restoration", () => {
  it("mounts the existing comparison experience and its layout fixes", () => {
    const page = read("../app/page.tsx");
    const compare = read("./calendar-profile-compare.tsx");
    const roommates = read("./roommates-view.tsx");
    const week = read("./week-view.tsx");

    expect(roommates).toContain('import { CalendarProfileCompare } from "@/components/calendar-profile-compare";');
    expect(roommates).toContain("<CalendarProfileCompare />");
    expect(page).toContain('import "./calendar-profile-compare-fullscreen.css";');
    expect(page).toContain('import "./calendar-profile-compare-time-align.css";');
    expect(page).toContain('import "./mobile-calendar-compare-accessibility.css";');

    expect(compare).toContain('[data-week-calendar="true"]');
    expect(compare).toContain('lifeos:open-calendar-profile-compare');
    expect(compare).toContain('josh: "Josh"');
    expect(compare).toContain('joel: "Joel"');
    expect(compare).toContain('arav: "Arav"');
    expect(week).toContain('data-week-calendar="true"');
  });
});

