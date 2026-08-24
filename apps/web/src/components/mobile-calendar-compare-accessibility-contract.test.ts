import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar comparison accessibility", () => {
  it("keeps comparison actions at the mobile touch-target floor", () => {
    const page = read("../app/page.tsx");
    const css = read("../app/mobile-calendar-compare-accessibility.css");

    expect(page).toContain('import "./mobile-calendar-compare-accessibility.css";');
    expect(css).toContain('[class*="calendar-profile-compare_action"] button');
    expect(css).toContain('[class*="calendar-profile-compare_dateControls"] button');
    expect(css).toContain('[class*="calendar-profile-compare_profilePickerHeader"] > button');
    expect(css).toContain('[class*="calendar-profile-compare_profilePickerFooter"] button');
    expect(css).toContain("min-width: 44px !important;");
    expect(css).toContain("min-height: 44px !important;");
  });
});
