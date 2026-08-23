import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Today recreation hours", () => {
  it("mounts a live Activity Center and Rec Center West hours surface on Today", () => {
    const page = read("../app/page.tsx");
    const surface = read("./today-recreation-hours.tsx");

    expect(page).toContain('import { TodayRecreationHours } from "@/components/today-recreation-hours";');
    expect(page).toContain("<TodayRecreationHours />");
    expect(surface).toContain('fetch("/api/integrations/utd/campus-status"');
    expect(surface).toContain('"activity-center"');
    expect(surface).toContain('"rec-center-west"');
    expect(surface).toContain("facility.hoursToday");
    expect(surface).not.toMatch(/Today · \d{1,2}:\d{2} [AP]M/);
  });
});
