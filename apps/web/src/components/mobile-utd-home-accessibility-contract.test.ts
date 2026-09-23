import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile UTD accessibility", () => {
  it("keeps UTD phone controls touch-safe in the active secondary-surface owner", () => {
    const css = read("../app/mobile-secondary-ui.css");
    const utd = css.indexOf("/* UTD");

    expect(utd).toBeGreaterThan(-1);
    expect(css.slice(utd)).toContain('data-lifeos-utd-view="true"');
    expect(css.slice(utd)).toContain("min-height: 44px !important;");
    expect(css.slice(utd)).toContain("min-width: 44px !important;");
  });
});
