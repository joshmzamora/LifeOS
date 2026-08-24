import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile contextual Today accessibility", () => {
  it("keeps alternative suggestion buttons at the mobile touch-target floor", () => {
    const css = read("./contextual-today-companion.module.css");
    const mobileRule = css.match(/@media \(max-width: 720px\)[\s\S]*?\.alternatives button \{([\s\S]*?)\n  \}/)?.[1];

    expect(mobileRule).toBeDefined();
    expect(mobileRule).toContain("min-height: 44px;");
    expect(mobileRule).not.toContain("min-height: 32px;");
  });
});
