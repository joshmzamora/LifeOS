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

  it("keeps the UTD chooser touch-safe and responsive without a duplicate desktop owner", () => {
    const utdCss = read("./utd-five-tab-hub.module.css");
    expect(utdCss).toContain(".grid {");
    expect(utdCss).toContain("display: flex;");
    expect(utdCss).toContain("overflow-x: auto;");
    expect(utdCss).toContain("min-height: 44px;");
    expect(utdCss).toContain("@media (max-width: 720px)");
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

  it("keeps Today on an explicit schedule-and-task canvas instead of cascade order hacks", () => {
    const today = read("./today-view.tsx");
    const todayCss = read("./today-view.module.css");
    expect(today).toContain("todayStyles.dayCanvas");
    expect(today).toContain("todayStyles.scheduleColumn");
    expect(today).toContain("todayStyles.taskRail");
    expect(today).toContain('aria-label="Tasks for this day"');
    expect(todayCss).toContain("grid-template-columns: minmax(0, 1fr) minmax(300px, 360px);");
    expect(todayCss).toContain("position: sticky;");
    expect(todayCss).toContain("@media (max-width: 899px)");
  });

  it("loads shared presentation before platform owners and resolves theme last", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos-ui.css");
    const sharedIndex = page.indexOf('import "./shared-presentation.css";');
    const mobileIndex = page.indexOf('import "./mobile-first/index.css";');
    const desktopIndex = page.indexOf('import "./desktop-web.css";');
    const themeIndex = page.indexOf('import "./dark-theme.css";');
    expect(sharedIndex).toBeGreaterThanOrEqual(0);
    expect(sharedIndex).toBeLessThan(mobileIndex);
    expect(mobileIndex).toBeLessThan(desktopIndex);
    expect(desktopIndex).toBeLessThan(themeIndex);
    expect(globalUi).not.toContain('@import "./desktop-web.css";');
    expect(globalUi).not.toContain('@import "./dark-theme.css";');
    expect(read("../app/desktop-web.css")).toContain('.sidebar .nav-item[data-active="true"]');
    expect(read("../app/dark-theme.css")).toContain('html[data-lifeos-desktop-web="true"] .sidebar .nav-item[data-active="true"]');
  });

  it("avoids hard-coded black and white selected states in shared navigation surfaces", () => {
    const unified = read("../app/unified-lifeos.css");
    const native = read("../app/mobile-compat-native-features.css");
    const core = read("../app/desktop-web.css");
    expect(unified).not.toContain('background: #fff;');
    expect(unified).not.toContain('color: #000;');
    expect(native).not.toContain('background: #fff;\n    color: #000;');
    expect(core).toContain('background: var(--surface-raised);');
    expect(core).toContain('box-shadow: inset 2px 0 0 var(--ink);');
  });
});
