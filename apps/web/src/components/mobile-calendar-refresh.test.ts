import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar refresh", () => {
  it("mounts the mobile day and comparison enhancements", () => {
    const page = read("../app/page.tsx");
    expect(page).toContain('import "./mobile-calendar-day.css"');
    expect(page).toContain('import "./mobile-calendar-compare-exclusive.css"');
    expect(page).toContain("<MobileCalendarProfileCompare />");
    expect(page).toContain("<MobileCalendarNextUp />");
  });

  it("keeps the normal phone calendar focused on a readable day timeline", () => {
    const css = read("../app/mobile-calendar-day.css");
    expect(css).toContain('.week-view [class*="dayStrip"]');
    expect(css).toContain('.week-view [class*="timedEvent"]');
    expect(css).toContain("mobile-calendar-next-up");
    expect(css).toContain('button[aria-label="Next week"]');
  });

  it("uses a stacked mobile comparison with shared free-time discovery", () => {
    const component = read("./mobile-calendar-profile-compare.tsx");
    const css = read("./mobile-calendar-profile-compare.module.css");
    expect(component).toContain("Everyone free");
    expect(component).toContain("sharedFreeWindows");
    expect(component).toContain("styles.lanes");
    expect(component).toContain("styles.lane");
    expect(component).toContain("lifeos:open-calendar-profile-compare");
    expect(css).toContain(".lane {");
    expect(css).toContain("grid-template-columns: 76px minmax(0, 1fr)");
    expect(css).not.toContain("min-width: 720px");
  });

  it("prevents the legacy desktop compare modal from stacking over mobile compare", () => {
    const css = read("../app/mobile-calendar-compare-exclusive.css");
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
