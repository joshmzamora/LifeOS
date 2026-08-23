import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar week strip", () => {
  it("keeps all seven days visible and removes the phone view switch", () => {
    const page = read("../app/page.tsx");
    const css = read("../app/mobile-calendar-week-strip.css");

    const bugfixImport = page.indexOf('import "./mobile-bugfixes.css";');
    const finalImport = page.indexOf('import "./mobile-calendar-week-strip.css";');
    expect(bugfixImport).toBeGreaterThan(-1);
    expect(finalImport).toBeGreaterThan(bugfixImport);

    expect(css).toContain('html[data-lifeos-standalone="true"] [data-week-calendar="true"] .lifeos-outlook-calendar-toolbar');
    expect(css).toContain("display: none !important;");
    expect(css).toContain('grid-template-columns: repeat(7, minmax(0, 1fr)) !important;');
    expect(css).toContain('[class*="dayStripSpacer"]');
    expect(css).toContain('display: none !important;');
    expect(css).toContain('[class*="dayTab"]');
    expect(css).toContain('min-width: 0 !important;');
    expect(css).toContain('overflow-x: hidden !important;');
    expect(css).toContain('touch-action: pan-y !important;');
  });
});
