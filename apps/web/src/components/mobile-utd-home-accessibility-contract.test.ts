import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile UTD Home accessibility", () => {
  it("keeps UTD Home actions at the mobile touch-target floor", () => {
    const css = read("../app/mobile-utd-accessibility.css");

    expect(css).toContain('[class*="homeIntro"] > button');
    expect(css).toContain('[class*="campusSubnav"] button');
    expect(css).toContain('[class*="editorTitle"] button');
    expect(css).toContain('[class*="moduleEditorRow"] button');
    expect(css.match(/min-height: 44px !important;/g)?.length).toBeGreaterThanOrEqual(3);
    expect(css).toContain("min-width: 44px !important;");
  });
});
