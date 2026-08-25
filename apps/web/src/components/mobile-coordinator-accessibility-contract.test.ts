import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile coordinator accessibility", () => {
  it("keeps coordinator controls at the mobile touch-target floor", () => {
    const css = read("../app/mobile-dining-accessibility.css");

    expect(css).toContain('section[aria-labelledby="coordinator-title"] button');
    expect(css).toContain('section[aria-labelledby="coordinator-title"] select');
    expect(css).toContain("min-height: 44px;");
    expect(css).toContain("min-width: 44px;");
  });
});
