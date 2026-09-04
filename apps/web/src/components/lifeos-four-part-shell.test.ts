import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("LifeOS four-part shell", () => {
  it("preserves the four UTD tools inside the unified LifeOS shell", () => {
    const page = read("../app/page.tsx");
    const app = read("./lifeos-app.tsx");
    const shell = read("./lifeos-four-part-shell.tsx");

    expect(page).toContain("<LifeOSApp />");
    expect(app).toContain("<LifeOSFourPartShell embedded showTracker={false} />");
    expect(shell).toContain('id: "tracker", label: "Tracker"');
    expect(shell).toContain('id: "gym", label: "RCW Gym"');
    expect(shell).toContain('id: "hours", label: "UTD Hours"');
    expect(shell).toContain('id: "dining", label: "DHW Menu"');
    expect(shell.match(/id: "(?:tracker|gym|hours|dining)", label:/g)).toHaveLength(4);
  });

  it("uses live UTD endpoints and keeps a verified Dining Hall West menu fallback", () => {
    const shell = read("./lifeos-four-part-shell.tsx");

    expect(shell).toContain('fetch("/api/integrations/utd/campus-status"');
    expect(shell).toContain('fetch("/api/integrations/utd/dining"');
    expect(shell).toContain("/api/integrations/utd/dining/menu?locationId=");
    expect(shell).toContain('const DHW_LOCATION_ID = "5871478b3191a200db4e6a2b"');
    expect(shell).not.toMatch(/crowd(?:ed|ing)?\s*(?:level|score|estimate)/i);
  });

  it("shows the official weekly dining schedule with selectable days and split hours", () => {
    const shell = read("./lifeos-four-part-shell.tsx");

    expect(shell).toContain("dining?.schedule");
    expect(shell).toContain("hours-day-strip");
    expect(shell).toContain("item.windows.map");
    expect(shell).toContain("Official weekly schedule");
  });

  it("keeps the compact RCW plans grounded in official facility information", () => {
    const shell = read("./lifeos-four-part-shell.tsx");

    expect(shell).toContain("Cardio fitness space");
    expect(shell).toContain("Multipurpose room");
    expect(shell).toContain("Prepare for badminton or volleyball");
    expect(shell).toContain("Workout plans");
    expect(shell).toContain("Facility details");
    expect(shell).toContain("https://urec.utdallas.edu/urec-facilities/");
  });

  it("keeps the four main destinations available in the phone navigation", () => {
    const css = read("../app/four-part-lifeos.css");

    expect(css).toContain("grid-template-columns: repeat(4, 1fr);");
    expect(css).toContain("min-height: 64px;");
    expect(css).toContain("env(safe-area-inset-bottom)");
  });
});
