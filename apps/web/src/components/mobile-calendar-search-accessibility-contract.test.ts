import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile calendar search accessibility", () => {
  it("keeps the search clear action at the mobile touch-target floor", () => {
    const css = read("./outlook-green-mobile-chrome.module.css");
    const mobileBlock = css.match(/@media \(max-width: 720px\) \{([\s\S]*)\n\}/)?.[1];
    const clearRule = mobileBlock?.match(/\.searchField button \{([\s\S]*?)\n  \}/)?.[1];

    expect(clearRule).toBeDefined();
    expect(clearRule).toContain("width: 44px;");
    expect(clearRule).toContain("height: 44px;");
  });
});
