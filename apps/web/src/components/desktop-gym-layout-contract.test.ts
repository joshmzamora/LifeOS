import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop Gym layout", () => {
  it("uses a PC-specific presentation without changing the mobile Gym stylesheet", () => {
    const wrapper = read("./gym-surface-without-location-auto-find.tsx");
    const desktopCss = read("./gym-surface-desktop.module.css");

    expect(wrapper).toContain('import desktopStyles from "./gym-surface-desktop.module.css";');
    expect(wrapper).toContain("desktopStyles.desktopGym");
    expect(desktopCss).toContain("@media (min-width: 900px)");
    expect(desktopCss).toContain('nav[aria-label="Gym navigation"]');
    expect(desktopCss).toContain("top: 88px;");
    expect(desktopCss).toContain("max-width: 960px;");
    expect(desktopCss).toContain('section[aria-label="Active workout"]');
    expect(desktopCss).not.toContain("@media (max-width:");
  });
});
