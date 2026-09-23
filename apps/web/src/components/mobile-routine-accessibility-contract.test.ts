import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile routine accessibility", () => {
  it("keeps the standalone routine add action touch-safe in the component owner", () => {
    const css = read("./routine-management.module.css");

    expect(css).toContain(':global(html[data-lifeos-standalone="true"])');
    expect(css).toContain("min-height: 44px;");
  });
});
