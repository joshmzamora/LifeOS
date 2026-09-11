import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("LifeOS mobile UI v2", () => {
  it("routes phone styling through one owned mobile system", () => {
    const page = read("../app/page.tsx");

    expect(page).toContain('import "./mobile-lifeos-v2.css"');
    expect(page).not.toContain('import "./mobile-calendar-day.css"');
    expect(page).not.toContain('import "./mobile-calendar-polish.css"');
  });

  it("builds a safe-area-aware app shell and a forced five-column bottom navigation", () => {
    const mobile = read("../app/mobile-lifeos-v2.css");
    const navigation = read("./navigation-simple.module.css");

    expect(mobile).toContain("--lifeos-mobile-control: 44px");
    expect(mobile).toContain("env(safe-area-inset-bottom)");
    expect(mobile).toContain(".mobile-nav-wrap");
    expect(mobile).toContain(".mobile-quick-add");
    expect(mobile).toContain("padding:\n      max(14px, env(safe-area-inset-top))");
    expect(navigation).toContain("grid-template-columns: repeat(5, minmax(0, 1fr)) !important");
    expect(navigation).toContain("grid-auto-flow: column");
    expect(navigation).toContain("min-height: 58px");
    expect(navigation).toContain("font-size: 10px");
  });

  it("owns the major mobile surfaces instead of only patching Calendar", () => {
    const mobile = read("../app/mobile-lifeos-v2.css");

    expect(mobile).toContain('[data-week-calendar="true"]');
    expect(mobile).toContain('[data-simple-todo-view="true"]');
    expect(mobile).toContain(".unified-more-view");
    expect(mobile).toContain(".unified-campus-view");
    expect(mobile).toContain("dialog.lifeos-modal-sheet");
    expect(mobile).toContain(".mobile-calendar-next-up");
    expect(mobile).toContain("section[class*=\"mobile-calendar-profile-compare_panel\"]");
  });

  it("keeps mobile forms comfortable and avoids iOS focus zoom", () => {
    const mobile = read("../app/mobile-lifeos-v2.css");

    expect(mobile).toContain(".field input,\n  .field select,\n  .field textarea");
    expect(mobile).toContain("min-height: 48px");
    expect(mobile).toContain("font-size: 16px");
    expect(mobile).toContain(".form-actions");
    expect(mobile).toContain("position: sticky");
  });
});
