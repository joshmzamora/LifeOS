import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar layout contract", () => {
  it("shows one selected timeline day while keeping the complete week strip visible", () => {
    const focus = read("../app/mobile-calendar-focus.css");

    expect(focus).toContain(
      '[data-week-calendar="true"] .lifeos-outlook-calendar-toolbar {\n    display: none !important;',
    );
    expect(focus).toContain(
      '[class*="dayStripSpacer"] {\n    display: block !important;',
    );
    expect(focus).toContain(
      '[class*="dayStrip"] {\n    grid-template-columns: var(--week-time-width) repeat(7, minmax(0, 1fr)) !important;',
    );
    expect(focus).toContain(
      '[class*="dayTab"] {\n    display: grid !important;\n    min-width: 0 !important;',
    );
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
  });
});
