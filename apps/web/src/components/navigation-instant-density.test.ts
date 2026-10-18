import { describe, expect, it } from "vitest";
import { readSource } from "@/test/read-source";

describe("instant navigation and compact shared layout", () => {
  it("restores view scroll positions without smooth animated transitions", () => {
    const hook = readSource(import.meta.url, "../lib/hooks/use-app-navigation.ts");
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    expect(hook).toContain('behavior: "instant" as ScrollBehavior');
    expect(mobile).toContain("scroll-behavior: auto;");
    expect(mobile).not.toContain("html {\n    scroll-behavior: smooth;");
  });
  it("switches in one state update, retaining visited screens without idle mounting", () => {
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    const shell = readSource(import.meta.url, "./lifeos-navigation-shell.tsx");
    expect(app).toContain("setVisited((previous) => previous.has(activeView) && previous.has(view)");
    expect(app).toContain("navigate(view, utdSection)");
    expect(app).toContain("visited={visited}");
    expect(app).not.toContain("visited.current");
    expect(shell).toContain('preloadLifeOSView("todo")');
    expect(shell).toContain('preloadLifeOSView("utd")');
  });

  it("shows the selected mobile tab without animated lens or glyph delays", () => {
    const components = readSource(import.meta.url, "../app/styles/components.css");
    const nav = components.slice(components.indexOf("/* ===== navigation-simple component"), components.indexOf("/* ===== preferences component"));
    expect(nav).toContain("grid-template-columns: repeat(4, minmax(0, 1fr)) !important;");
    expect(nav.match(/transition: none;/g)?.length).toBeGreaterThanOrEqual(4);
    expect(nav).not.toContain("transform 260ms");
  });
});
