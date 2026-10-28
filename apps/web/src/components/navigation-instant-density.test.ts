import { describe, expect, it } from "vitest";
import { readSource } from "@/test/read-source";
import { settleViewPreload } from "@/lib/navigation/view-preload";

describe("instant navigation and compact shared layout", () => {
  it("treats successful and failed background view preloads as best-effort", async () => {
    await expect(settleViewPreload(Promise.resolve({ default: "loaded" }))).resolves.toBeUndefined();
    await expect(settleViewPreload(Promise.reject(new Error("offline chunk unavailable")))).resolves.toBeUndefined();
    const preload = readSource(import.meta.url, "../lib/navigation/view-preload.ts");
    expect(preload.match(/void settleViewPreload\(import\(/g)).toHaveLength(5);
    const switcher = readSource(import.meta.url, "./calendar-kind-switcher.tsx");
    expect(switcher).toContain("onPointerEnter={preloadPersonalCalendarView}");
    expect(preload).not.toContain('import("@/components/upcoming-view")');
  });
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
    expect(shell).not.toContain('preloadLifeOSView');
    const navigation = readSource(import.meta.url, "./navigation.tsx");
    expect(navigation).toContain('onPointerEnter={() => preloadLifeOSView(item.id)}');
    expect(navigation).toContain('onFocus={() => preloadLifeOSView(item.id)}');
    expect(navigation).toContain('onTouchStart={() => preloadLifeOSView(item.id)}');
  });

  it("shows the selected mobile tab without animated lens or glyph delays", () => {
    const components = readSource(import.meta.url, "../app/lifeos.css");
    const nav = components.slice(components.indexOf("/* ===== navigation-simple component"), components.indexOf("/* ===== preferences component"));
    expect(nav).toContain("grid-template-columns: repeat(4, minmax(0, 1fr)) !important;");
    expect(nav.match(/transition: none;/g)?.length).toBeGreaterThanOrEqual(4);
    expect(nav).not.toContain("transform 260ms");
  });
});
