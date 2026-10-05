import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("Gym location auto-find disabled", () => {
  it("keeps UTD Gym routed through the temporary auto-find guard", () => {
    const page = read("../app/page.tsx");
    const shell = read("./utd-hub.tsx");
    const legacy = read("./utd-campus-panel.tsx");
    const guard = read("./gym-surface-without-location-auto-find.tsx");
    const css = read("../app/gym-presentation.css");
    expect(page).toContain('import "./gym-presentation.css";');
    expect(shell).toContain('<UtdCampusPanel part="gym" />');
    expect(legacy).toContain("<GymSurfaceWithoutLocationAutoFind");
    expect(guard).toContain('const GYM_STORAGE_KEY = "lifeos.gym.v1";');
    expect(guard).toContain("autoOpen: false");
    expect(css).toContain("button:has(svg.lucide-map-pin)");
    expect(css).toContain("button:has(svg.lucide-map-pin) + label");
  });
});
