import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("desktop Gym layout", () => {
  it("keeps desktop geometry in the single stylesheet", () => {
    const wrapper = read("./embedded-gym-surface.tsx");
    const gym = read("./gym-surface.tsx");
    const css = read("../app/lifeos.css");

    expect(wrapper).toContain("gymSurfaceDesktopStyles as desktopStyles");
    expect(wrapper).toContain("desktopStyles.desktopGym");
    expect(gym).toContain('<h1 className="lifeos-page-title">');
    expect(gym).toContain('<div className={styles.mainScroll}>');
    expect(css).toContain("/* ===== gym-surface-desktop component layout and states ===== */");
    expect(css).toContain("@media (min-width: 900px)");
    expect(css).toContain('nav[aria-label="Gym navigation"]');
    expect(css).toContain("top: 88px;");
    expect(css).toContain("max-width: 960px;");
    expect(css).toContain('section[aria-label="Active workout"]');
    expect(css).toContain('section[aria-label="Gym"] > [class*="gym-surface_mainScroll"]');
    expect(css).toContain(".gym-surface_historySummary em { overflow: hidden; color: color-mix(in srgb, var(--ink) 66%, transparent);");
    expect(css).toContain("background: var(--lifeos-segment-selected);");
  });

  it("takes tab colors and borders from the app-wide theme", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("--gym-card-border: var(--lifeos-panel-border);");
    expect(css).toContain("--gym-surface: var(--lifeos-panel-raised);");
    expect(css).toContain("background: var(--lifeos-segment-selected);");
    expect(css).not.toContain("--gym-surface: rgba(255, 255, 255, .96);");
  });
});
