import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

// Contracts follow the current feature owners after component extraction.
function readMobileCalendarProfileCompareSource(): string {
  return [
    "./mobile-calendar-profile-compare.tsx",
    "../lib/hooks/use-calendar-profile-compare.ts",
  ].map(read).join("\n");
}

function readCalendarProfileCompareSource(): string {
  return [
    "./calendar-profile-compare.tsx",
    "../lib/hooks/use-calendar-profile-compare.ts",
  ].map(read).join("\n");
}

describe("mobile calendar refresh", () => {
  it("keeps the mobile calendar comparison out of Roommates", () => {
    const shell = read("./lifeos-app.tsx");
    const roommates = read("./roommates-view.tsx");
    expect(shell).toContain('import("@/components/mobile-calendar-next-up")');
    expect(shell).toContain('activeView === "week" && <MobileCalendarNextUp />');
    expect(roommates).not.toContain('import { MobileCalendarProfileCompare } from "@/components/mobile-calendar-profile-compare";');
    expect(roommates).not.toContain("<MobileCalendarProfileCompare />");
  });

  it("mounts the mobile comparison at the document root so it fills the phone viewport", () => {
    const component = readMobileCalendarProfileCompareSource();
    const css = read("../app/lifeos.css");
    expect(component).toContain('import { createPortal } from "react-dom";');
    expect(component).toContain("return createPortal(");
    expect(component).toContain("document.body");
    expect(css).toContain("position: fixed");
    expect(css).toContain("inset: 0");
    expect(css).toContain("grid-template-rows: auto auto auto minmax(0, 1fr)");
  });

  it("uses a side-by-side mobile comparison with shared free-time discovery", () => {
    const component = readMobileCalendarProfileCompareSource();
    const css = read("../app/lifeos.css");
    expect(component).toContain("Everyone free");
    expect(component).toContain("sharedFreeWindows");
    expect(component).toContain("styles.lanes");
    expect(component).toContain("styles.lane");
    expect(component).toContain("data-count={orderedProfiles.length}");
    expect(component).toContain("loadComparePreferences(profileLocalStorage(), current)");
    expect(component).toContain("setSelectedProfiles(preferences.profiles)");
    expect(component).toContain("lifeos:open-calendar-profile-compare");
    expect(css).toContain(".mobile-calendar-profile-compare_lane {");
    expect(css).toContain('.mobile-calendar-profile-compare_lanes[data-count="3"]');
    expect(css).toContain("grid-template-columns: repeat(3, minmax(0, 1fr))");
    expect(css.slice(css.indexOf("/* ===== mobile-calendar-profile-compare"), css.indexOf("/* ===== mobile-profiles-surface"))).not.toContain("min-width: 720px");
  });

  it("prevents the legacy desktop compare modal from stacking over mobile compare", () => {
    const desktop = readCalendarProfileCompareSource();
    const css = read("../app/lifeos.css");
    expect(desktop).toContain('if ((mode === "mobile") !== mobile) return;');
    expect(css).toContain("@media (max-width: 720px)");
    expect(css).toContain(".calendar-profile-compare_panel[data-profile-count]");
    expect(css).toContain(".calendar-profile-compare_backdrop");
    expect(css).toContain("display: none !important;");
  });

  it("keeps all mobile compare actions at or above a 44px touch target", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("width: 44px");
    expect(css).toContain("height: 44px");
  });
});

