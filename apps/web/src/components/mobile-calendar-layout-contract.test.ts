import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar layout contract", () => {
  it("keeps the full seven-day week visible instead of falling back to one selected day", () => {
    const focus = read("../app/mobile-calendar-focus.css");

    const spacer = focus.indexOf('[class*="dayStripSpacer"]');
    const columnGrid = focus.indexOf('[class*="dayColumns"],', spacer);
    const visibleColumn = focus.indexOf('div[aria-label$="touch and hold, empty time to add an event."]:not([data-outlook-hidden="true"])', columnGrid);
    const weekStrip = focus.indexOf('[data-outlook-view="week"] section[aria-label="Week calendar"] [class*="dayStrip"]', visibleColumn);
    const weekColumns = focus.indexOf('[data-outlook-view="week"] section[aria-label="Week calendar"] [class*="dayColumns"]', weekStrip);

    expect(spacer).toBeGreaterThan(-1);
    expect(focus.slice(spacer, spacer + 140)).toContain("display: block !important;");
    expect(columnGrid).toBeGreaterThan(-1);
    expect(focus.slice(columnGrid, columnGrid + 360)).toContain("display: grid !important;");
    expect(visibleColumn).toBeGreaterThan(-1);
    expect(focus.slice(visibleColumn, visibleColumn + 260)).toContain("display: block !important;");
    expect(weekStrip).toBeGreaterThan(-1);
    expect(focus.slice(weekStrip, weekStrip + 260)).toContain(
      "grid-template-columns: var(--week-time-width) repeat(7, minmax(0, 1fr)) !important;",
    );
    expect(weekColumns).toBeGreaterThan(-1);
    expect(focus.slice(weekColumns, weekColumns + 430)).toContain(
      "grid-template-columns: repeat(7, minmax(0, 1fr)) !important;",
    );
  });
});
