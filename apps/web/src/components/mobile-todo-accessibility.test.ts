import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile To Do accessibility", () => {
  it("keeps filter buttons above the 44px touch-target floor in the active mobile owner", () => {
    const css = read("../app/mobile-compat-pwa.css");
    const start = css.indexOf('[data-todo-view="true"] [class*="filters"] button {');

    expect(start).toBeGreaterThan(-1);
    expect(css.slice(start, start + 420)).toContain("min-height: 46px !important;");
  });
});
