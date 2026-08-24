import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile routine accessibility", () => {
  it("keeps routine actions and weekday selectors at the mobile touch-target floor", () => {
    const page = read("../app/page.tsx");
    const css = read("../app/mobile-routine-accessibility.css");

    expect(page).toContain('import "./mobile-routine-accessibility.css";');
    expect(css).toContain('[class*="routine-management_routineActions"] button');
    expect(css).toContain('[class*="routine-management_days"] span');
    expect(css).toContain("min-height: 44px !important;");
  });
});
