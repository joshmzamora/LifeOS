import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("Calendar responsive foundation", () => {
  it("loads and activates the canonical desktop calendar presentation", () => {
    const page = read("../app/page.tsx");
    const layout = read("../app/layout.tsx");

    expect(page).toContain('import "./desktop-calendar-outlook-final.css";');
    expect(layout).toContain('const desktop = matchMedia("(min-width: 900px)")');
    expect(layout).toContain('dataset.lifeosDesktopWeb = "true"');
    expect(layout).toContain('desktop.addEventListener("change", syncDesktop)');
  });

  it("offers Tasks as a Calendar visibility mode", () => {
    const controls = read("./calendar-visibility-controls.tsx");
    const styles = read("./calendar-visibility-controls.module.css");

    expect(controls).toContain('{ id: "tasks", label: "Tasks" }');
    expect(styles).toContain('data-calendar-filter="tasks"');
    expect(styles).toContain('data-calendar-task="true"');
  });
});
