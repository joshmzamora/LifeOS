import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("responsive Settings layout", () => {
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
