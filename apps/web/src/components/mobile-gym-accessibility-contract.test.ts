import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile Gym accessibility", () => {
  it("keeps the Progress unit switch at the mobile touch-target floor", () => {
    const page = read("../app/page.tsx");
    const css = read("../app/mobile-gym-accessibility.css");

    expect(page).toContain('import "./mobile-gym-accessibility.css";');
    expect(css).toContain('[class*="gym-surface_unitSwitch"] button');
    expect(css).toContain("min-height: 44px !important;");
  });
});
