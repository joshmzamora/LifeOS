import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("live-device mobile layout", () => {
  it("loads screenshot-driven tuning after the owned mobile system", () => {
    const page = read("../app/page.tsx");
    const v2 = page.indexOf('import "./mobile-lifeos-v2.css"');
    const live = page.indexOf('import "./mobile-live-device.css"');
    expect(v2).toBeGreaterThanOrEqual(0);
    expect(live).toBeGreaterThan(v2);
  });

  it("protects the real iPhone fixes", () => {
    const css = read("../app/mobile-live-device.css");
    expect(css).toContain('grid-template-columns: minmax(0, 1fr) auto !important');
    expect(css).toContain('aria-label="Calendar type"');
    expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr)) !important');
    expect(css).toContain('[data-simple-todo-view="true"]');
    expect(css).toContain('[class*="chore-board"]');
    expect(css).toContain('[class*="utd-discovery"]');
    expect(css).toContain('background: var(--surface) !important');
  });
});
