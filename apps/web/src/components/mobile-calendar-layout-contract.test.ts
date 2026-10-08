import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile calendar layout contract", () => {
  it("keeps superseded Calendar patch layers out of the runtime cascade", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos.css");

    for (const obsolete of [
      "mobile-bugfixes.css",
      "mobile-calendar-refinement.css",
      "mobile-calendar-focus.css",
      "mobile-calendar-week-strip.css",
    ]) {
      expect(page).not.toContain(obsolete);
      expect(globalUi).not.toContain(obsolete);
    }
  });

  it("keeps all seven dates visible in the canonical mobile owner", () => {
    const css = read("../app/lifeos.css");

    expect(css).toContain(".lifeos-outlook-calendar-toolbar");
    expect(css).toContain("display: none !important;");
    expect(css).toContain("grid-template-columns: repeat(7, minmax(0, 1fr)) !important;");
    expect(css).toContain('[class*="dayStripSpacer"]');
    expect(css).toContain("overflow: hidden !important;");
    expect(css).toContain('[class*="dayTab"]');
    expect(css).toContain("min-width: 0 !important;");
  });

  it("keeps Calendar geometry in the component module instead of a second global patch stack", () => {
    const css = read("../app/lifeos.css");

    expect(css).toContain(".week-view_allDayColumns");
    expect(css).toContain(".week-view_dayColumns");
    expect(css.match(/grid-template-columns: repeat\(7, minmax\(0, 1fr\)\);/g)?.length)
      .toBeGreaterThanOrEqual(2);
    expect(css).toContain(".week-view_timelineScroll");
  });
});
