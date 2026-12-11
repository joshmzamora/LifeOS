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
    expect(controls).toContain('{ id: "tasks", label: "Tasks" }');
  });
});
