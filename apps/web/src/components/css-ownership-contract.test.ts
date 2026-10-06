import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

function cssImports(source: string): string[] {
  return Array.from(source.matchAll(/(?:import\s+|@import\s+)["']\.\/([^"']+\.css)["']/g), (match) => match[1]);
}

describe("LifeOS CSS ownership", () => {
  it("keeps legacy mobile compatibility layers out of the global cascade", () => {
    const globalUi = read("../app/lifeos-ui.css");

    expect(cssImports(globalUi)).toEqual([]);
    expect(globalUi).not.toContain("mobile-compat-");
    expect(globalUi).not.toContain("mobile-minimal-content.css");
  });

  it("keeps one canonical mobile entrypoint", () => {
    const page = read("../app/page.tsx");
    expect(page).toContain('import "./mobile-first.css";');
    expect(page).not.toContain("mobile-first/index.css");
    expect(page).not.toContain("refinement.css");
    expect(page).not.toContain("mobile-polish.css");
    expect(page).not.toContain("mobile-dining-accessibility.css");
  });

  it("keeps page-level feature CSS consolidated by feature", () => {
    const page = read("../app/page.tsx");

    for (const owner of [
      "trackers.css",
      "calendar-profile-compare.css",
      "utd-campus.css",
    ]) {
      expect(page).toContain(`import "./${owner}";`);
    }

    for (const obsolete of [
      "trackers-dark.css",
      "trackers-outlook.css",
      "gym-location-auto-find-disabled.css",
      "mobile-gym-accessibility.css",
      "gym-presentation.css",
      "calendar-profile-compare-fullscreen.css",
      "calendar-profile-compare-time-align.css",
      "mobile-calendar-compare-accessibility.css",
      "mobile-calendar-compare-exclusive.css",
      "mobile-todo-breakpoint.css",
      "todo-minimal-mobile.css",
      "todo-mobile.css",
      "four-part-lifeos.css",
      "unified-lifeos.css",
    ]) {
      expect(page).not.toContain(obsolete);
    }
  });

  it("keeps desktop and theme ownership out of superseded split layers", () => {
    const page = read("../app/page.tsx");

    for (const obsolete of [
      "desktop-web-responsive.css",
      "desktop-core-refinement.css",
      "quiet-lifeos.css",
      "lifeos-ui-legacy.css",
    ]) {
      expect(page).not.toContain(obsolete);
    }

    const desktop = page.indexOf('import "./desktop-web.css";');
    const calendar = page.indexOf('import "./desktop-calendar-outlook-final.css";');
    const theme = page.indexOf('import "./dark-theme.css";');

    expect(desktop).toBeGreaterThan(-1);
    expect(calendar).toBeGreaterThan(desktop);
    expect(theme).toBeGreaterThan(calendar);
  });
});
