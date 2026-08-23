import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile presentation contract", () => {
  it("loads one canonical global responsive presentation layer", () => {
    const page = read("../app/page.tsx");

    expect(page).toContain('import "./responsive-presentation.css";');
    expect(page).not.toContain("mobile-desktop-parity.css");
    expect(page).not.toContain("mobile-pc-screen-parity.css");
    expect(page).not.toContain("mobile-calendar-pc-fix.css");
  });

  it("loads targeted mobile bugfixes after page presentation layers", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos-ui.css");
    const bugfixes = read("../app/mobile-bugfixes.css");

    expect(page.indexOf('import "./mobile-bugfixes.css";')).toBeGreaterThan(
      page.indexOf('import "./responsive-presentation.css";'),
    );
    expect(globalUi).not.toContain('@import "./mobile-bugfixes.css";');
    expect(bugfixes).toContain("grid-template-rows: auto auto minmax(0, 1fr) !important;");
    expect(bugfixes).toContain("repeat(7, minmax(0, 1fr)) !important;");
  });

  it("keeps the phone primary navigation at four destinations", () => {
    const navigationCss = read("./unified-mobile-navigation.module.css");

    expect(navigationCss).toContain("grid-template-columns: repeat(4, minmax(0, 1fr));");
    expect(navigationCss).not.toContain("grid-template-columns: repeat(5");
  });

  it("keeps final phone primary navigation targets touch-safe", () => {
    const bugfixes = read("../app/mobile-bugfixes.css");
    const primaryButtonRule = bugfixes.lastIndexOf(
      'html[data-lifeos-standalone="true"] [data-outlook-mobile-nav="true"] > nav[aria-label="Primary navigation"] > button {',
    );

    expect(primaryButtonRule).toBeGreaterThan(-1);
    expect(bugfixes.slice(primaryButtonRule, primaryButtonRule + 220)).toContain("min-height: 44px !important;");
    expect(bugfixes.slice(primaryButtonRule, primaryButtonRule + 220)).not.toContain("min-height: 42px !important;");
  });

  it("keeps mobile calendar controls touch-safe in normal and focus modes", () => {
    const bugfixes = read("../app/mobile-bugfixes.css");
    const focus = read("../app/mobile-calendar-focus.css");
    const finalViewSwitchButton = bugfixes.lastIndexOf(
      'html[data-lifeos-standalone="true"] [data-week-calendar="true"] .lifeos-outlook-view-switch > button {',
    );
    const focusViewSwitchButton = focus.lastIndexOf(
      'html[data-lifeos-standalone="true"] [data-week-calendar="true"][data-mobile-calendar-focus="true"] .lifeos-outlook-view-switch button {',
    );
    const focusHeaderButton = focus.lastIndexOf(
      'html[data-lifeos-standalone="true"] [data-week-calendar="true"][data-mobile-calendar-focus="true"] > header [class*="controls"] button {',
    );

    expect(finalViewSwitchButton).toBeGreaterThan(-1);
    expect(bugfixes.slice(finalViewSwitchButton, finalViewSwitchButton + 180)).toContain("min-height: 44px !important;");
    expect(bugfixes.slice(finalViewSwitchButton, finalViewSwitchButton + 180)).not.toContain("min-height: 38px !important;");
    expect(focusViewSwitchButton).toBeGreaterThan(-1);
    expect(focus.slice(focusViewSwitchButton, focusViewSwitchButton + 180)).toContain("min-height: 44px !important;");
    expect(focus.slice(focusViewSwitchButton, focusViewSwitchButton + 180)).not.toContain("min-height: 26px !important;");
    expect(focusHeaderButton).toBeGreaterThan(-1);
    expect(focus.slice(focusHeaderButton, focusHeaderButton + 300)).toContain("min-height: 44px !important;");
    expect(focus.slice(focusHeaderButton, focusHeaderButton + 300)).not.toContain("min-height: 31px !important;");
  });

  it("keeps mobile add-sheet actions touch-safe", () => {
    const nativeEditor = read("../app/add-item-native.css");
    const cancelButton = nativeEditor.indexOf(
      'html[data-lifeos-standalone="true"] .add-sheet .sheet-header > button {',
    );
    const deleteButton = nativeEditor.indexOf(
      'html[data-lifeos-standalone="true"] .add-sheet .form-actions button[class*="deleteButton"] {',
    );

    expect(cancelButton).toBeGreaterThan(-1);
    expect(nativeEditor.slice(cancelButton, cancelButton + 240)).toContain("height: 44px;");
    expect(nativeEditor.slice(cancelButton, cancelButton + 240)).toContain("min-height: 44px;");
    expect(nativeEditor.slice(cancelButton, cancelButton + 240)).not.toContain("height: 36px;");
    expect(deleteButton).toBeGreaterThan(-1);
    expect(nativeEditor.slice(deleteButton, deleteButton + 220)).toContain("min-height: 44px;");
    expect(nativeEditor.slice(deleteButton, deleteButton + 220)).not.toContain("min-height: 42px;");
  });

  it("does not shrink phone calendar events back to unreadable text", () => {
    const responsiveCss = read("../app/responsive-presentation.css");

    expect(responsiveCss).toContain('[data-outlook-view="day"] [class*="timedEvent"] strong');
    expect(responsiveCss).toContain("font-size: 12px !important;");
    expect(responsiveCss).not.toContain("font-size: 5.75px");
    expect(responsiveCss).not.toContain("font-size: 6.5px");
    expect(responsiveCss).not.toContain("font-size: 7px");
  });

  it("does not restore the standalone viewport repair and reload loop", () => {
    const layout = read("../app/layout.tsx");

    expect(layout).not.toContain("lifeos-standalone-viewport-lock");
    expect(layout).not.toContain("lifeos:viewport-reload-at");
    expect(layout).not.toContain("location.reload()");
    expect(layout).not.toContain("userScalable: false");
  });

  it("allows explicit light mode in the phone PWA", () => {
    const appearance = read("../lib/preferences/appearance.ts");
    const preference = read("./appearance-preference.tsx");

    expect(preference).toContain('{ value: "light", label: "Light"');
    expect(appearance).toContain("const applied = resolvedAppearance(");
    expect(appearance).not.toContain('outlookPhone ? "dark"');
    expect(appearance).not.toContain('lifeosStandalone === "true"');
  });
});