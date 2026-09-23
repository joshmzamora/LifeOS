import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Gym location auto-find disabled", () => {
  it("keeps UTD Gym routed through the temporary auto-find guard", () => {
    const page = read("../app/page.tsx");
    const shell = read("./lifeos-four-part-shell.tsx");
    const legacy = read("./lifeos-four-part-shell-legacy.tsx");
    const guard = read("./gym-surface-without-location-auto-find.tsx");
    const css = read("../app/gym-presentation.css");
    expect(page).toContain('import "./gym-presentation.css";');
    expect(shell).toContain('<LegacyLifeOSFourPartShell embedded section="gym" />');
    expect(legacy).toContain("<GymSurfaceWithoutLocationAutoFind");
    expect(guard).toContain('const GYM_STORAGE_KEY = "lifeos.gym.v1";');
    expect(guard).toContain("autoOpen: false");
    expect(css).toContain("button:has(svg.lucide-map-pin)");
    expect(css).toContain("button:has(svg.lucide-map-pin) + label");
  });
});
