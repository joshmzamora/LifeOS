import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile Today recreation surface", () => {
  it("keeps recreation styling in its component module with touch-safe mobile actions", () => {
    const css = read("./today-recreation-hours.module.css");

    expect(css).toContain("@media (max-width: 720px)");
    expect(css).toContain("min-height: 44px;");
    expect(css).toContain(':global(html[data-lifeos-standalone="true"]) .root');
  });
});
