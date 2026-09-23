import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function read(relativeUrl: string): string {
  return readFileSync(fileURLToPath(new URL(relativeUrl, import.meta.url)), "utf8");
}

describe("desktop LifeOS shell polish", () => {
  it("keeps More with the desktop primary navigation", () => {
    const navigationCss = read("./navigation-simple.module.css");
    const globalCss = read("../app/lifeos-ui.css");

    expect(navigationCss).toContain("@media (min-width: 900px)");
    expect(navigationCss).toContain('.item[data-view="more"]');
    expect(navigationCss).toContain("margin-top: 0;");
    expect(globalCss).toContain('.sidebar .nav-item[data-view="more"]');
    expect(globalCss).toContain("margin-top: 0 !important;");
  });

  it("uses a five-column UTD chooser on desktop without changing the phone breakpoint", () => {
    const utdCss = read("./utd-five-tab-hub.module.css");

    expect(utdCss).toContain("@media (min-width: 900px)");
    expect(utdCss).toContain("grid-template-columns: repeat(5, minmax(0, 1fr));");
    expect(utdCss).toContain("@media (max-width: 600px)");
  });

  it("keeps desktop sidebar rows full-width without the old edge-to-edge active slab", () => {
    const desktopCss = read("../app/desktop-web.css");
    const navigationCss = read("./navigation-simple.module.css");

    expect(desktopCss).toContain("width: 100%;");
    expect(desktopCss).toContain("margin-right: 0;");
    expect(desktopCss).toContain("min-height: 46px;");
    expect(desktopCss).toContain("border-radius: 10px;");
    expect(desktopCss).toContain("box-shadow: inset 2px 0 0 var(--ink);");
    expect(navigationCss).not.toContain("var(--green-soft) 72%, white");
  });

  it("keeps desktop light and dark palettes intentionally distinct", () => {
    const themeCss = read("../app/dark-theme.css");

    expect(themeCss).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="light"]');
    expect(themeCss).toContain("--paper: #f4f4f1;");
    expect(themeCss).toContain("--lifeos-desktop-border: rgba(23, 23, 22, .13);");
    expect(themeCss).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="dark"]');
    expect(themeCss).toContain("--paper: #0b0b0d;");
    expect(themeCss).toContain("--surface: #131316;");
    expect(themeCss).toContain("--lifeos-focus-ring: rgba(243, 243, 244, .16);");
  });

  it("keeps To Do surfaces and status indicators theme-safe", () => {
    const todoCss = read("./simple-todo-view.module.css");

    expect(todoCss).toContain("background: var(--surface);");
    expect(todoCss).toContain("border: 1px solid var(--line);");
    expect(todoCss).toContain("background: var(--surface-raised);");
    expect(todoCss).toContain("background: var(--ink);");
    expect(todoCss).not.toContain("background: rgba(255, 255, 255, .38);");
  });


  it("loads shared presentation before platform owners and resolves theme last", () => {
    const page = read("../app/page.tsx");
    const legacy = read("../app/lifeos-ui-legacy.css");
    const shared = read("../app/shared-presentation.css");

    const sharedIndex = page.indexOf('import "./shared-presentation.css";');
    const mobileIndex = page.indexOf('import "./mobile-first/index.css";');
    const desktopIndex = page.indexOf('import "./desktop-web.css";');
    const themeIndex = page.indexOf('import "./dark-theme.css";');

    expect(sharedIndex).toBeGreaterThanOrEqual(0);
    expect(sharedIndex).toBeLessThan(mobileIndex);
    expect(mobileIndex).toBeLessThan(desktopIndex);
    expect(desktopIndex).toBeLessThan(themeIndex);
    expect(legacy).not.toContain('@import "./desktop-web.css";');
    expect(legacy).not.toContain('@import "./dark-theme.css";');
    expect(shared).not.toContain('.nav-item::before { display: none !important; }');
    expect(shared).not.toContain('.nav-item[data-active="true"]');
    const theme = read("../app/dark-theme.css");
    const sharedThemeSection = theme.slice(0, theme.indexOf("/* Desktop appearance polish"));
    expect(sharedThemeSection).not.toContain('.nav-item[data-active="true"]');
  });

  it("avoids hard-coded black and white selected states in shared navigation surfaces", () => {
    const unified = read("../app/unified-lifeos.css");
    const native = read("../app/native-ui-clean.css");
    const core = read("../app/desktop-core-refinement.css");

    expect(unified).not.toContain('background: #fff;');
    expect(unified).not.toContain('color: #000;');
    expect(native).not.toContain('background: #fff;\n    color: #000;');
    expect(core).toContain('background: var(--surface-raised);');
    expect(core).toContain('box-shadow: inset 2px 0 0 var(--ink);');
  });

});
