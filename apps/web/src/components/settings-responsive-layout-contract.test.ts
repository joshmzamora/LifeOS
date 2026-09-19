import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("responsive settings layout", () => {
  it("keeps both settings sections reachable and uses the wide desktop canvas", () => {
    const component = read("./settings-view.tsx");
    const css = read("./settings-workspace.module.css");

    expect(component).toContain('aria-label="Settings sections"');
    expect(component).toContain('href="#routine-settings"');
    expect(component).toContain('href="#calendar-settings"');
    expect(component).toContain("layoutStyles.settingsGrid");
    expect(css).toContain("max-width: 1320px !important;");
    expect(css).toContain("grid-template-columns: minmax(0, 1.7fr) minmax(340px, 0.8fr);");
    expect(css).toContain("position: sticky;");
  });

  it("returns to one column before the desktop panes become cramped", () => {
    const css = read("./settings-workspace.module.css");

    expect(css).toContain("@media (max-width: 960px)");
    expect(css).toContain("grid-template-columns: minmax(0, 1fr);");
    expect(css).toContain("max-width: 780px !important;");
  });
});

describe("mobile chore controls", () => {
  it("reserves independent 44px columns for completion and delete controls", () => {
    const css = read("./chore-board.module.css");

    expect(css).toMatch(/@media \(max-width: 760px\)[\s\S]*?\.chore \{[\s\S]*?grid-template-columns: 44px minmax\(0, 1fr\) 44px;/);
    expect(css).toMatch(/@media \(max-width: 760px\)[\s\S]*?\.check \{[\s\S]*?width: 44px;[\s\S]*?height: 44px;/);
  });
});
