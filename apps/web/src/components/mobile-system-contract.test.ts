import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("mobile presentation contract", () => {
  it("loads only the canonical responsive and phone presentation owners", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos-ui.css");

    expect(page).toContain('import "./four-part-lifeos.css";');
    expect(page).toContain('import "./mobile-first/index.css";');
    for (const obsolete of [
      "mobile-bugfixes.css",
      "mobile-calendar-refinement.css",
      "mobile-calendar-focus.css",
      "responsive-presentation.css",
    ]) {
      expect(page).not.toContain(obsolete);
      expect(globalUi).not.toContain(obsolete);
    }
  });

  it("keeps the phone primary navigation at five touch-safe destinations", () => {
    const navigation = read("./navigation-simple.module.css");
    const unified = read("./unified-mobile-navigation.module.css");

    expect(unified).toContain("grid-template-columns: repeat(5, minmax(0, 1fr));");
    expect(navigation).toContain("grid-template-columns: repeat(5, minmax(0, 1fr)) !important;");
    expect(navigation).toContain("min-height: 55px;");
  });

  it("keeps Calendar phone-native in the canonical mobile owner", () => {
    const css = read("../app/mobile-first.css");

    expect(css).toContain(".lifeos-outlook-calendar-toolbar");
    expect(css).toContain("display: none !important;");
    expect(css).toContain("grid-template-columns: repeat(7, minmax(0, 1fr)) !important;");
    expect(css).toContain('[class*="dayStripSpacer"]');
    expect(css).toContain("min-height: 59px !important;");
  });

  it("keeps mobile add-sheet actions touch-safe", () => {
    const css = read("../app/mobile-compat-native-features.css");
    const cancelButton = css.indexOf(
      'html[data-lifeos-standalone="true"] .add-sheet .sheet-header > button {',
    );
    const deleteButton = css.indexOf(
      'html[data-lifeos-standalone="true"] .add-sheet .form-actions button[class*="deleteButton"] {',
    );

    expect(cancelButton).toBeGreaterThan(-1);
    expect(css.slice(cancelButton, cancelButton + 240)).toContain("height: 44px;");
    expect(css.slice(cancelButton, cancelButton + 240)).toContain("min-height: 44px;");
    expect(deleteButton).toBeGreaterThan(-1);
    expect(css.slice(deleteButton, deleteButton + 220)).toContain("min-height: 44px;");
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
