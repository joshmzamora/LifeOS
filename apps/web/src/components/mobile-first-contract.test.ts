import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("LifeOS mobile-first UI", () => {
  it("uses one page-level phone owner instead of stacked patch stylesheets", () => {
    const page = read("../app/page.tsx");
    expect(page).toContain('import "./mobile-first.css"');
    expect(page).not.toContain("mobile-lifeos-v2.css");
    expect(page).not.toContain("mobile-live-device.css");
    expect(page).not.toContain("mobile-calendar-polish.css");
    expect(page).not.toContain("mobile-calendar-day.css");
  });

  it("defines a safe-area-aware mobile shell and persistent navigation boundary", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain("--m-touch: 44px");
    expect(css).toContain("env(safe-area-inset-bottom)");
    expect(css).toContain(".mobile-nav-wrap");
    expect(css).toContain("background: var(--surface)");
    expect(css).toContain("calc(var(--m-bottom) + 34px)");
  });

  it("treats Calendar, To Do, Roommates and Upcoming as phone surfaces, not squeezed desktop pages", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain('[data-week-calendar="true"]');
    expect(css).toContain('aria-label="Calendar type"');
    expect(css).toContain('week-workload_summaryGrid');
    expect(css).toContain('upcoming-calendar-view_commandBar');
    expect(css).toContain('[data-simple-todo-view="true"]');
    expect(css).toContain('[data-roommates-view="true"]');
    expect(css).toContain('chore-board_composer');
  });

  it("reflows Tracker rows instead of preserving the desktop table geometry", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain("grid-template-areas:\n      \"copy control\"\n      \"week week\"");
    expect(css).toContain(".tracker-week span");
    expect(css).toContain("width: 8px");
    expect(css).toContain(".stepper-control");
    expect(css).toContain("width: 118px");
  });

  it("prevents accidental horizontal clipping in primary UTD controls", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain('nav[aria-label="UTD sections"]');
    expect(css).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(css).toContain('utd-discovery_shortcuts');
    expect(css).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    expect(css).toContain(".dhw-period-tabs");
    expect(css).toContain(".dhw-diet-filters");
  });

  it("moves secondary Hours controls ahead of long results in the mobile flow", () => {
    const css = read("../app/mobile-first.css");
    expect(css).toContain(".hours-toolbar {\n    order: 5");
    expect(css).toContain(".hours-facility-rail {\n    order: 6");
    expect(css).toContain(".hours-schedule,\n  .unified-campus-view .four-part-loading");
  });
});
