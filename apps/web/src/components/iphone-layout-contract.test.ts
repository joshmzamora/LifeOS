import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("iPhone layout contract", () => {
  it("keeps the item editor above the dock and bound to the viewport", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain(".app-shell > .sheet-backdrop {");
    expect(css).toContain("position: fixed;");
    expect(css).toContain(".app-shell:has(> .sheet-backdrop) .mobile-nav-wrap");
    expect(css).toContain(".app-shell:has(> .sheet-backdrop) .mobile-quick-add");
    expect(css).toContain(".app-shell > .sheet-backdrop > .add-sheet {");
    expect(css).toContain("overflow-y: auto;");
  });

  it("exposes all seven Today dates and all roommate filters", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain(".today-view > .day-strip {");
    expect(css).toContain("grid-template-columns: repeat(7, minmax(0, 1fr));");
    expect(css).toContain('nav[aria-label="Filter chores by roommate"]');
    expect(css).toContain("flex-wrap: wrap;");
  });

  it("keeps icon-only Daily actions named for assistive technology", () => {
    const tracker = read("./tracker-dashboard-v2.tsx");
    expect(tracker).toContain('aria-label="Reset today"');
    expect(tracker).toContain('aria-label="Add tracker"');
  });

  it("does not let To Do task-check styles enlarge tracker setup indicators", () => {
    const css = read("../app/todo-mobile.css");
    expect(css).toContain('button[data-lifeos-task-toggle="true"]');
    expect(css).not.toContain('[class*="check"]');
  });
});
