import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile More drawer accessibility", () => {
  it("keeps the visible close button at the mobile touch-target floor", () => {
    const css = read("./unified-mobile-navigation.module.css");
    const mobileBlock = css.match(/@media \(max-width: 720px\) \{([\s\S]*?)\n\}\n\n@media \(min-width: 900px\)/)?.[1];
    const closeRule = mobileBlock?.match(/\.drawerHeader button \{([\s\S]*?)\n  \}/)?.[1];

    expect(closeRule).toBeDefined();
    expect(closeRule).toContain("width: 44px;");
    expect(closeRule).toContain("height: 44px;");
    expect(closeRule).not.toContain("width: 40px;");
    expect(closeRule).not.toContain("height: 40px;");
  });
});
