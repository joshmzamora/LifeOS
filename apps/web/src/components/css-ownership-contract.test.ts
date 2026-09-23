import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

function cssImports(source: string): string[] {
  return Array.from(source.matchAll(/(?:import\s+|@import\s+)["']\.\/([^"']+\.css)["']/g), (match) => match[1]);
}

describe("LifeOS CSS ownership", () => {
  it("keeps the global compatibility cascade bounded and explicit", () => {
    const globalUi = read("../app/lifeos-ui.css");

    expect(cssImports(globalUi)).toEqual([
      "mobile-compat-platform.css",
      "mobile-compat-shell.css",
      "mobile-compat-features.css",
      "mobile-compat-native-features.css",
      "mobile-compat-pwa.css",
      "mobile-compat-overlays.css",
      "mobile-minimal-content.css",
    ]);
  });

  it("keeps one canonical mobile entrypoint", () => {
    const page = read("../app/page.tsx");
    const mobileEntry = read("../app/mobile-first/index.css");

    expect(page).toContain('import "./mobile-first/index.css";');
    expect(mobileEntry.match(/@import/g)?.length).toBe(1);
    expect(mobileEntry).toContain('@import "../mobile-first.css";');
    expect(mobileEntry).not.toContain("refinement.css");
    expect(mobileEntry).not.toContain("mobile-polish.css");
  });

  it("keeps page-level feature CSS consolidated by feature", () => {
    const page = read("../app/page.tsx");

    for (const owner of [
      "trackers.css",
      "gym-presentation.css",
      "calendar-profile-compare.css",
      "todo-mobile.css",
    ]) {
      expect(page).toContain(`import "./${owner}";`);
    }

    for (const obsolete of [
      "trackers-dark.css",
      "trackers-outlook.css",
      "gym-location-auto-find-disabled.css",
      "mobile-gym-accessibility.css",
      "calendar-profile-compare-fullscreen.css",
      "calendar-profile-compare-time-align.css",
      "mobile-calendar-compare-accessibility.css",
      "mobile-calendar-compare-exclusive.css",
      "mobile-todo-breakpoint.css",
      "todo-minimal-mobile.css",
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
