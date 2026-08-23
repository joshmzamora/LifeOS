import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar week strip", () => {
  it("keeps all seven days visible without a horizontal view switch", () => {
    const cascade = read("../app/lifeos-ui.css");
    const css = read("../app/mobile-calendar-week-strip.css");

    expect(cascade).toContain('@import "./mobile-ui-audit.css";\n\n/* Calendar width must resolve after the audit layer so all seven days fit on phones. */\n@import "./mobile-calendar-week-strip.css";');
    expect(css).toContain('.lifeos-outlook-calendar-toolbar {\n    display: none !important;');
    expect(css).toContain('grid-template-columns: var(--week-time-width) repeat(7, minmax(0, 1fr)) !important;');
    expect(css).toContain('[class*="dayTab"] {');
    expect(css).toContain('min-width: 0 !important;');
    expect(css).toContain('overflow-x: hidden !important;');
    expect(css).toContain('touch-action: pan-y !important;');
  });
});
