import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar refresh", () => {
  it("mounts the mobile day and comparison enhancements", () => {
    const page = read("../app/page.tsx");
    const roommates = read("./roommates-view.tsx");
    expect(page).toContain('import "./calendar-profile-compare.css"');
    expect(page).toContain("<MobileCalendarNextUp />");
    expect(roommates).toContain('import { MobileCalendarProfileCompare } from "@/components/mobile-calendar-profile-compare";');
    expect(roommates).toContain("<MobileCalendarProfileCompare />");
  });

  it("mounts the mobile comparison at the document root so it fills the phone viewport", () => {
    const component = read("./mobile-calendar-profile-compare.tsx");
    const css = read("./mobile-calendar-profile-compare.module.css");
    expect(component).toContain('import { createPortal } from "react-dom";');
    expect(component).toContain("return createPortal(");
    expect(component).toContain("document.body");
    expect(css).toContain("position: fixed");
    expect(css).toContain("inset: 0");
    expect(css).toContain("grid-template-rows: auto auto auto minmax(0, 1fr)");
  });

  it("uses a side-by-side mobile comparison with shared free-time discovery", () => {
    const component = read("./mobile-calendar-profile-compare.tsx");
    const css = read("./mobile-calendar-profile-compare.module.css");
    expect(component).toContain("Everyone free");
    expect(component).toContain("sharedFreeWindows");
    expect(component).toContain("styles.lanes");
    expect(component).toContain("styles.lane");
    expect(component).toContain("data-count={orderedProfiles.length}");
    expect(component).toContain("loadComparePreferences(profileLocalStorage(), current)");
    expect(component).toContain("setSelectedProfiles(preferences.profiles)");
    expect(component).toContain("lifeos:open-calendar-profile-compare");
    expect(css).toContain(".lane {");
    expect(css).toContain('.lanes[data-count="3"]');
    expect(css).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(css).not.toContain("min-width: 720px");
  });

  it("prevents the legacy desktop compare modal from stacking over mobile compare", () => {
    const desktop = read("./calendar-profile-compare.tsx");
    const css = read("../app/calendar-profile-compare.css");
    expect(desktop).toContain('if (usesMobileCalendarCompare()) return;');
    expect(css).toContain("@media (max-width: 720px)");
    expect(css).toContain('[class*="calendar-profile-compare_panel"][data-profile-count]');
    expect(css).toContain('[class*="calendar-profile-compare_backdrop"]');
    expect(css).toContain("display: none !important;");
  });

  it("keeps all mobile compare actions at or above a 44px touch target", () => {
    const css = read("./mobile-calendar-profile-compare.module.css");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("width: 44px");
    expect(css).toContain("height: 44px");
  });
});

