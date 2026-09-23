import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("iPhone LifeOS polish", () => {
  it("keeps the standalone phone shell safe-area aware and readable", () => {
    const css = read("../app/mobile-first/mobile-polish.css");

    expect(css).toContain("/* iPhone polish: denser native chrome, calmer sheets, stronger readability. */");
    expect(css).toContain("@media (max-width: 480px)");
    expect(css).toContain('html[data-lifeos-standalone="true"] .mobile-nav-wrap');
    expect(css).toContain("backdrop-filter: saturate(145%) blur(18px);");
    expect(css).toContain("padding-top: max(16px, calc(env(safe-area-inset-top) + 6px));");
    expect(css).toContain("border-radius: 24px 24px 0 0;");
    expect(css).toContain("min-height: 48px;");
  });

  it("keeps primary To Do rows thumb-sized", () => {
    const css = read("../app/todo-minimal-mobile.css");

    expect(css).toContain("min-height: 44px !important;");
    expect(css).toContain("grid-template-columns: 34px minmax(0, 1fr) 34px !important;");
    expect(css).toContain("font-size: 15px !important;");
  });

  it("keeps the bottom navigation legible without increasing its footprint", () => {
    const css = read("./navigation-simple.module.css");

    expect(css).toContain("min-height: 55px;");
    expect(css).toContain("font-size: 10.5px;");
    expect(css).toContain("width: 42px;");
    expect(css).toContain("height: 29px;");
  });
});
