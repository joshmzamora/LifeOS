import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("LifeOS four-part shell", () => {
  it("uses the current UTD hub while delegating feature surfaces to the legacy implementation", () => {
    const page = read("../app/page.tsx");
    const app = read("./lifeos-app.tsx");
    const shell = read("./lifeos-four-part-shell.tsx");
    const legacy = read("./lifeos-four-part-shell-legacy.tsx");

    expect(page).toContain("<LifeOSApp />");
    expect(app).toContain('<LifeOSFourPartShell embedded section="gym" />');
    expect(app).toContain('<LifeOSFourPartShell embedded section="utd" />');
    expect(shell).not.toContain('id: "tracker", label: "Tracker"');
    expect(shell).toContain('id: "gym", label: "Gym"');
    expect(shell).toContain('id: "hours", label: "Hours"');
    expect(shell).toContain('id: "dining", label: "Dining"');
    expect(shell.match(/id: "(?:gym|hours|dining)", label:/g)).toHaveLength(3);
    expect(shell).toContain('<LegacyLifeOSFourPartShell embedded section="gym" />');
    expect(shell).toContain('<LegacyLifeOSFourPartShell embedded section="utd" initialPart={tab}');
    expect(shell).toContain('aria-label="UTD campus shortcuts"');
    expect(shell).toContain("https://map.utdallas.edu/");
    expect(shell).toContain("https://services.utdallas.edu/transit/park/");
    expect(shell).toContain("https://services.utdallas.edu/transit/cruiser/");
    expect(legacy).toContain('const UTD_PARTS = PARTS.filter((part) => part.id === "hours" || part.id === "dining")');
  });

  it("uses live UTD endpoints and keeps a verified Dining Hall West menu fallback", () => {
    const shell = read("./lifeos-four-part-shell-legacy.tsx");
    const cache = read("../lib/integrations/utd/client-view-cache.ts");
    expect(shell).toContain("CAMPUS_STATUS_CACHE");
    expect(shell).toContain("DINING_STATUS_CACHE");
    expect(shell).toContain("diningMenuCache");
    expect(shell).toContain("readClientViewSnapshot");
    expect(cache).toContain('url: "/api/integrations/utd/campus-status"');
    expect(cache).toContain('url: "/api/integrations/utd/dining"');
    expect(cache).toContain("/api/integrations/utd/dining/menu?locationId=");
    expect(shell).toContain('const DHW_LOCATION_ID = "5871478b3191a200db4e6a2b"');
    expect(shell).not.toMatch(/crowd(?:ed|ing)?\s*(?:level|score|estimate)/i);
  });

  it("shows the official weekly dining schedule with selectable days and split hours", () => {
    const shell = read("./lifeos-four-part-shell-legacy.tsx");
    expect(shell).toContain("dining?.schedule");
    expect(shell).toContain("hours-day-strip");
    expect(shell).toContain("item.windows.map");
    expect(shell).toContain("Official schedule");
  });

  it("uses a real upper-lower split and opens the full workout logger", () => {
    const shell = read("./lifeos-four-part-shell-legacy.tsx");
    const gym = read("./gym-surface.tsx");
    expect(shell).toContain('"upper-a"');
    expect(shell).toContain('"lower-a"');
    expect(shell).toContain('"upper-b"');
    expect(shell).toContain('"lower-b"');
    expect(shell).toContain("Upper / lower · 4 days");
    expect(shell).toContain("recommendNextGymRoutine");
    expect(shell).toContain("new CustomEvent(OPEN_GYM_EVENT");
    expect(gym).toContain("detail?.routineId");
    expect(gym).toContain("createWorkoutFromRoutine");
    expect(shell).toContain("Facility details");
    expect(shell).toContain("https://urec.utdallas.edu/urec-facilities/");
  });

  it("makes hours an open-now decision surface with direct dining access", () => {
    const shell = read("./lifeos-four-part-shell-legacy.tsx");
    expect(shell).toContain('["open", "Open now"]');
    expect(shell).toContain('className="hours-overview"');
    expect(shell).toContain("openDiningCount");
    expect(shell).toContain("openFacilityCount");
    expect(shell).toContain("hours-facility-rail");
    expect(shell).toContain("onOpenDining");
    expect(shell).toContain("View menu");
  });

  it("supports meal counts, menu search, and dietary filters", () => {
    const shell = read("./lifeos-four-part-shell-legacy.tsx");
    expect(shell).toContain("Search Dining Hall West menu");
    expect(shell).toContain("DINING_FILTERS");
    expect(shell).toContain("Gluten-friendly");
    expect(shell).toContain("matching dishes");
    expect(shell).toContain('className="dhw-location-summary"');
    expect(shell).toContain("collapsedCategories");
    expect(shell).toContain("aria-expanded={!collapsed}");
  });

  it("keeps the five simplified destinations available in the phone navigation", () => {
    const css = read("./navigation-simple.module.css");
    expect(css).toContain("grid-template-columns: repeat(5, minmax(0, 1fr))");
    expect(css).not.toContain('.item[data-view="track"]');
  });
});
