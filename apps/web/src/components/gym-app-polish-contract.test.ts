import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("Gym app presentation", () => {
  it("uses one canonical stylesheet, preserving phone, tablet and desktop layouts", () => {
    const wrapper = read("./embedded-gym-surface.tsx");
    const css = read("../app/lifeos.css");
    expect(wrapper).toContain("gymAppPolishStyles as appStyles");
    expect(wrapper).toContain("appStyles.gymApp");
    expect(css).toContain("/* ===== gym-app-polish component layout and states ===== */");
    expect(css).toContain("@media (max-width: 720px)");
    expect(css).toContain("@media (min-width: 721px) and (max-width: 899px)");
    expect(css).toContain("@media (min-width: 900px)");
    expect(css).toContain('nav[aria-label="Gym navigation"]');
    expect(css).toContain('section[aria-label="Active workout"]');
    expect(css).toContain("grid-template-columns: minmax(0, 1.35fr) minmax(300px, .65fr);");
    expect(css).toContain('gym-surface_swipeHint');
    expect(css).toContain("env(safe-area-inset-bottom)");
  });

  it("does not force light cards or hard-coded dark navigation in light mode", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("--gym-surface: var(--lifeos-panel-raised);");
    expect(css).toContain("background: color-mix(in srgb, var(--surface) 94%, transparent);");
    expect(css).toContain("font-family: var(--sans);");
    expect(css).not.toContain("--gym-surface: rgba(255, 255, 255, .96);");
  });
});
