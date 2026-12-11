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
    expect(component).toContain('import { createPortal } from "react-dom";');
    expect(component).toContain("return createPortal(");
    expect(component).toContain("document.body");
  });

  it("uses a side-by-side mobile comparison with shared free-time discovery", () => {
    const component = readMobileCalendarProfileCompareSource();
    expect(component).toContain("Everyone free");
    expect(component).toContain("sharedFreeWindows");
    expect(component).toContain("styles.lanes");
    expect(component).toContain("styles.lane");
    expect(component).toContain("data-count={orderedProfiles.length}");
    expect(component).toContain("loadComparePreferences(profileLocalStorage(), current)");
    expect(component).toContain("setSelectedProfiles(preferences.profiles)");
    expect(component).toContain("lifeos:open-calendar-profile-compare");
  });

  it("prevents the legacy desktop compare modal from stacking over mobile compare", () => {
    const desktop = readCalendarProfileCompareSource();
    expect(desktop).toContain('if ((mode === "mobile") !== mobile) return;');
  });
});

