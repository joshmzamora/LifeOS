import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("responsive Settings layout", () => {
  it("keeps the sticky iPhone section links clear of the status bar", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("top: calc(env(safe-area-inset-top) + 6px);");
    expect(css).toContain(".settings-workspace_sectionNav a:focus-visible");
    expect(css).toContain("outline: 2px solid var(--ink);");
  });

  it("retains section anchors and the wide desktop two-column layout", () => {
    const component = read("./settings-view.tsx");
    const css = read("../app/lifeos.css");
    expect(component).toContain('aria-label="Settings sections"');
    expect(component).toContain('href="#routine-settings"');
    expect(component).toContain('href="#calendar-settings"');
    expect(component).toContain("layoutStyles.settingsGrid");
    expect(css).toContain(".settings-workspace_settingsGrid {");
    expect(css).toContain("grid-template-columns: minmax(0, 2fr) minmax(400px, 0.9fr);");
    expect(css).toContain(".settings-workspace_calendarSection {");
    expect(css).toContain("@media (min-width: 1200px)");
    expect(css).toContain("position: sticky;");
  });

  it("reflows sections on smaller screens and keeps Settings navigation touch-safe", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain("@media (max-width: 960px)");
    expect(css).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(css).toContain(".settings-workspace_sectionNav a {");
    expect(css).toContain("min-height: 44px;");
    expect(css).toContain("env(safe-area-inset-bottom)");
  });

  it("keeps medium desktop Settings in one column to avoid cramped controls", () => {
    const css = read("../app/lifeos.css");
    const start = css.indexOf("/* ===== settings-workspace component");
    const end = css.indexOf("/* ===== simple-todo-view component", start);
    const settingsCss = css.slice(start, end);
    const wide = settingsCss.indexOf("@media (min-width: 1200px)");
    const tablet = settingsCss.indexOf("@media (max-width: 960px)");

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(wide).toBeGreaterThan(-1);
    expect(tablet).toBeGreaterThan(wide);
    expect(settingsCss.slice(0, wide)).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(settingsCss.slice(0, wide)).not.toContain("minmax(400px, 0.9fr)");
    expect(settingsCss.slice(wide, tablet)).toContain("grid-template-columns: minmax(0, 2fr) minmax(400px, 0.9fr);");
  });

  it("scrolls the actual section headings below the sticky glass bar and marks targeted sections", () => {
    const component = read("./settings-view.tsx");
    const css = read("../app/lifeos.css");
    const section = css.slice(css.indexOf("/* ===== settings-workspace component"), css.indexOf("/* ===== simple-todo-view component"));

    for (const sectionId of ["appearance-settings", "routine-settings", "calendar-settings"]) {
      expect(component).toContain(`href="#${sectionId}"`);
      expect(component).toContain(`id="${sectionId}"`);
      expect(section).toContain(`#${sectionId}:target`);
      expect(section).toContain(`a[href="#${sectionId}"]`);
    }
    expect(section).toContain("scroll-margin-top: 86px;");
    expect(section).toContain("background: var(--lifeos-segment-selected);");
    expect(section).toContain("@media (prefers-reduced-transparency: reduce)");
  });

  it("uses shared segmented colors and radii for Settings section links", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".settings-workspace_sectionNav");
    expect(css).toContain("border-radius: calc(var(--lifeos-segment-radius) - 3px);");
    expect(css).toContain("background: var(--lifeos-segment-background);");
  });
});

describe("mobile chore controls", () => {
  it("keeps separate, 44px touch targets for completion and delete", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".chore-board_chore");
    expect(css).toContain(".chore-board_check");
    expect(css).toContain("grid-template-columns: 44px minmax(0, 1fr) 44px;");
    expect(css).toContain("width: 44px;");
    expect(css).toContain("height: 44px;");
  });
});
