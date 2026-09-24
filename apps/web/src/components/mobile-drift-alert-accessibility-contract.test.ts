import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile drift alert presentation", () => {
  it("keeps the recovery action at the mobile touch-target floor", () => {
    const css = read("../app/mobile-compat-overlays.css");

    expect(css).toContain('html[data-lifeos-standalone="true"] .drift-alert button');
    expect(css).toContain("min-height: var(--lifeos-mobile-control) !important;");
  });
});
