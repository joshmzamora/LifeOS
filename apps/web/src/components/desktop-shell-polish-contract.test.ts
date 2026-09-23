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

  it("lets each desktop sidebar row own the full remaining click area", () => {
    const desktopCss = read("../app/desktop-web.css");

    expect(desktopCss).toContain("width: calc(100% + 14px);");
    expect(desktopCss).toContain("margin-right: -14px;");
    expect(desktopCss).toContain("width: 100%;");
    expect(desktopCss).toContain("min-height: 50px;");
    expect(desktopCss).toContain("border-radius: 16px 0 0 16px;");
  });

  it("keeps desktop light and dark palettes intentionally distinct", () => {
    const themeCss = read("../app/dark-theme.css");

    expect(themeCss).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="light"]');
    expect(themeCss).toContain("--paper: #f5f5f2;");
    expect(themeCss).toContain("--lifeos-desktop-border: rgba(23, 23, 22, .115);");
    expect(themeCss).toContain('html[data-lifeos-desktop-web="true"][data-lifeos-theme="dark"]');
    expect(themeCss).toContain("--paper: #0a0a0b;");
    expect(themeCss).toContain("--surface: #111113;");
    expect(themeCss).toContain("--lifeos-focus-ring: rgba(244, 244, 245, .14);");
  });

});
