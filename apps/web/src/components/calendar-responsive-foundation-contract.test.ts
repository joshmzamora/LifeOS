import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("Calendar responsive foundation", () => {
  it("uses the single stylesheet and still enables desktop Calendar at 900px", () => {
    const page = read("../app/page.tsx");
    const layout = read("../app/layout.tsx");
    expect(page).not.toMatch(/import\s+["'][^"']+\.css["']/);
    expect(layout).toContain('import "./lifeos.css";');
    expect(layout).toContain('const desktop = matchMedia("(min-width: 900px)")');
    expect(layout).toContain('dataset.lifeosDesktopWeb = "true"');
    expect(layout).toContain('desktop.addEventListener("change", syncDesktop)');
  });

  it("keeps Tasks in the filter and styles task visibility centrally", () => {
    const controls = read("./calendar-visibility-controls.tsx");
    const css = read("../app/lifeos.css");
    expect(controls).toContain('{ id: "tasks", label: "Tasks" }');
    expect(css).toContain('data-calendar-filter="tasks"');
    expect(css).toContain('data-calendar-task="true"');
  });

  it("uses shared panel and control tokens without losing Calendar geometry", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".week-view_calendarShell {");
    expect(css).toContain("border: 1px solid var(--lifeos-panel-border);");
    expect(css).toContain("border-radius: var(--lifeos-panel-radius);");
    expect(css).toContain("background: var(--lifeos-panel-background);");
    expect(css).toContain("min-height: var(--lifeos-segment-height);");
    expect(css).toContain(".week-view_dayStrip {");
  });
});
