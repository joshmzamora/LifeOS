import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Gym app presentation", () => {
  it("uses the dedicated all-device gym polish layer", () => {
    const wrapper = read("./gym-surface-without-location-auto-find.tsx");
    const css = read("./gym-app-polish.module.css");

    expect(wrapper).toContain('import appStyles from "./gym-app-polish.module.css";');
    expect(wrapper).toContain("appStyles.gymApp");
    expect(css).toContain('@media (max-width: 720px)');
    expect(css).toContain('@media (min-width: 721px) and (max-width: 899px)');
    expect(css).toContain('@media (min-width: 900px)');
    expect(css).toContain('nav[aria-label="Gym navigation"]');
    expect(css).toContain('section[aria-label="Active workout"]');
    expect(css).toContain('grid-template-columns: minmax(0, 1.35fr) minmax(300px, .65fr);');
    expect(css).toContain('border-radius: 0;');
    expect(css).toContain('[class*="gym-surface_swipeHint"]');
  });
});
