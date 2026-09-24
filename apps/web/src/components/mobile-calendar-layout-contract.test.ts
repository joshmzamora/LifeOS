import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar layout contract", () => {
  it("keeps superseded Calendar patch layers out of the runtime cascade", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos-ui.css");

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
    const css = read("../app/mobile-first.css");

    expect(css).toContain(".lifeos-outlook-calendar-toolbar");
    expect(css).toContain("display: none !important;");
    expect(css).toContain("grid-template-columns: repeat(7, minmax(0, 1fr)) !important;");
    expect(css).toContain('[class*="dayStripSpacer"]');
    expect(css).toContain("overflow: hidden !important;");
    expect(css).toContain('[class*="dayTab"]');
    expect(css).toContain("min-width: 0 !important;");
  });

  it("keeps Calendar geometry in the component module instead of a second global patch stack", () => {
    const css = read("./week-view.module.css");

    expect(css).toContain(".allDayColumns");
    expect(css).toContain(".dayColumns");
    expect(css.match(/grid-template-columns: repeat\(7, minmax\(0, 1fr\)\);/g)?.length)
      .toBeGreaterThanOrEqual(2);
    expect(css).toContain(".timelineScroll");
  });
});
