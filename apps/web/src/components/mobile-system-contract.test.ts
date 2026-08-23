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

  it("loads targeted mobile bugfixes before the canonical phone calendar layer", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos-ui.css");

    expect(page.indexOf('import "./mobile-bugfixes.css";')).toBeGreaterThan(
      page.indexOf('import "./responsive-presentation.css";'),
    );
    expect(page.indexOf('import "./mobile-calendar-refinement.css";')).toBeGreaterThan(
      page.indexOf('import "./mobile-bugfixes.css";'),
    );
    expect(page.indexOf('import "./mobile-calendar-focus.css";')).toBeGreaterThan(
      page.indexOf('import "./mobile-calendar-refinement.css";'),
    );
    expect(globalUi).not.toContain('@import "./mobile-bugfixes.css";');
    expect(globalUi).not.toContain("mobile-calendar-week-strip.css");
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

  it("keeps mobile calendar controls touch-safe without restoring the removed range switch", () => {
    const refinement = read("../app/mobile-calendar-refinement.css");
    const focus = read("../app/mobile-calendar-focus.css");
    const normalHeaderButton = refinement.indexOf(
      'html[data-lifeos-standalone="true"] [data-week-calendar="true"] > header [class*="controls"] button {',
    );
    const focusHeaderButton = focus.indexOf(
      'html[data-lifeos-standalone="true"] [data-week-calendar="true"][data-mobile-calendar-focus="true"] > header [class*="controls"] button {',
    );
    const nowJump = refinement.indexOf(
      'html[data-lifeos-standalone="true"] .week-native-now-jump {',
    );

    expect(normalHeaderButton).toBeGreaterThan(-1);
    expect(refinement.slice(normalHeaderButton, normalHeaderButton + 300)).toContain("min-height: 44px !important;");
    expect(focusHeaderButton).toBeGreaterThan(-1);
    expect(focus.slice(focusHeaderButton, focusHeaderButton + 300)).toContain("min-height: 44px !important;");
    expect(nowJump).toBeGreaterThan(-1);
    expect(refinement.slice(nowJump, nowJump + 260)).toContain("height: 44px !important;");
    expect(refinement.slice(nowJump, nowJump + 260)).toContain("min-height: 44px !important;");
    expect(refinement.slice(nowJump, nowJump + 260)).not.toContain("height: 40px !important;");
    expect(refinement).toContain(".lifeos-outlook-calendar-toolbar,");
    expect(refinement).toContain("display: none !important;");
    expect(focus).not.toContain("lifeos-outlook-view-switch");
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
