import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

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
    const utdCss = read("./utd-hub.module.css");
    expect(utdCss).toContain(".grid {");
    expect(utdCss).toContain("display: flex;");
    expect(utdCss).toContain("overflow-x: auto;");
    expect(utdCss).toContain("min-height: 50px;");
    expect(utdCss).toContain("min-height: 46px;");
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

  it("keeps Calendar primary and UTD directly accessible without a Today destination", () => {
    const navigation = read("./navigation.tsx");
    const app = read("./lifeos-app.tsx");
    expect(navigation).not.toContain('{ id: "today"');
    expect(navigation).toContain('{ id: "week", label: "Calendar"');
    expect(navigation).toContain('{ id: "utd", label: "UTD"');
    expect(app).not.toContain("<TodayView");
    expect(app).toContain('<UtdHub />');
  });

  it("loads shared presentation before platform owners and resolves theme last", () => {
    const page = read("../app/page.tsx");
    const globalUi = read("../app/lifeos-ui.css");
    const sharedIndex = page.indexOf('import "./shared-presentation.css";');
    const mobileIndex = page.indexOf('import "./mobile-first.css";');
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

  it("avoids resurrecting retired navigation layers or hard-coded selected states", () => {
    const page = read("../app/page.tsx");
    const navigation = read("./navigation-simple.module.css");
    const mobile = read("../app/mobile-first.css");
    const core = read("../app/desktop-web.css");

    expect(page).not.toContain("unified-lifeos.css");
    expect(page).not.toContain("mobile-compat-native-features.css");
    expect(navigation).not.toContain("background: #fff;");
    expect(mobile).not.toContain("background: #fff;\n    color: #000;");
    expect(core).toContain("background: var(--surface-raised);");
    expect(core).toContain("box-shadow: inset 2px 0 0 var(--ink);");
  });
});
