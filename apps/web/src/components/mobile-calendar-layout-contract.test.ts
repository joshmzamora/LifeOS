import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar layout contract", () => {
  it("loads one canonical phone calendar layer after shared mobile fixes", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos-ui.css");

    const bugfix = page.indexOf('import "./mobile-bugfixes.css";');
    const refinement = page.indexOf('import "./mobile-calendar-refinement.css";');
    const focus = page.indexOf('import "./mobile-calendar-focus.css";');

    expect(bugfix).toBeGreaterThan(-1);
    expect(refinement).toBeGreaterThan(bugfix);
    expect(focus).toBeGreaterThan(refinement);
    expect(page).not.toContain("mobile-calendar-week-strip.css");
    expect(globalUi).not.toContain("mobile-calendar-refinement.css");
    expect(globalUi).not.toContain("mobile-calendar-focus.css");
    expect(globalUi).not.toContain("mobile-calendar-week-strip.css");
  });

  it("keeps all seven dates visible with no horizontal range switch", () => {
    const refinement = read("../app/mobile-calendar-refinement.css");

    expect(refinement).toContain(
      '.lifeos-outlook-calendar-toolbar,\n  html[data-lifeos-standalone="true"] [data-week-calendar="true"] [role="group"][aria-label="Week view mode"] {\n    display: none !important;',
    );
    expect(refinement).toContain(
      'grid-template-columns: repeat(7, minmax(0, 1fr)) !important;',
    );
    expect(refinement).toContain(
      '[class*="dayStripSpacer"] {\n    display: none !important;',
    );
    expect(refinement).toContain("overflow-x: hidden !important;");
    expect(refinement).toContain("touch-action: pan-y !important;");
    expect(refinement).toContain('[class*="dayTab"] {');
    expect(refinement).toContain("min-width: 0 !important;");
  });

  it("shows only the selected day in the phone timeline and all-day rail", () => {
    const focus = read("../app/mobile-calendar-focus.css");

    expect(focus).toContain(
      'div[aria-label$="touch and hold, empty time to add an event."] {\n    display: none !important;',
    );
    expect(focus).toContain(
      'div[aria-label$="touch and hold, empty time to add an event."][data-selected="true"] {\n    display: block !important;',
    );
    expect(focus).toContain(
      '[class*="allDayColumns"] > div {\n    display: none !important;',
    );
    expect(focus).toContain(
      '[class*="allDayColumns"] > div[data-selected="true"] {\n    display: flex !important;',
    );
    expect(focus).not.toContain("lifeos-outlook-view-switch");
  });

  it("keeps phone Calendar add event-specific", () => {
    const refinement = read("../app/mobile-calendar-refinement.css");

    expect(refinement).toContain(
      'html[data-lifeos-standalone="true"][data-lifeos-active-view="week"] .add-sheet .kind-switch',
    );
    expect(refinement).toContain("display: none !important;");
  });
});
