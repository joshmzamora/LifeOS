import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AppView } from "./navigation";
import { LifeOSNavigationShell } from "./lifeos-navigation-shell";

vi.mock("./navigation", () => ({ Navigation: () => null }));
vi.mock("./appearance-quick-toggle", () => ({ AppearanceQuickToggle: () => null }));

describe("Calendar-only mobile quick add", () => {
  const screens: AppView[] = ["week", "upcoming", "todo", "roommates", "utd", "more", "settings"];

  it("renders the floating plus only in Calendar and its Upcoming view", () => {
    for (const activeView of screens) {
      const html = renderToStaticMarkup(createElement(LifeOSNavigationShell, {
        activeView,
        navigationReady: true,
        onChange: () => undefined,
        onAdd: () => undefined,
        onCalendarAdd: () => undefined,
        loading: false,
        connection: "online",
      }));
      const calendar = activeView === "week" || activeView === "upcoming";
      expect(html.includes('class="mobile-quick-add"')).toBe(calendar);
      expect(html.includes('aria-label="Add calendar event"')).toBe(calendar);
      expect(html).toContain('class="sidebar-add"');
    }
  });

  it("does not flash the Calendar plus before navigation restores a non-calendar screen", () => {
    const html = renderToStaticMarkup(createElement(LifeOSNavigationShell, {
      activeView: "week",
      navigationReady: false,
      onChange: () => undefined,
      onAdd: () => undefined,
      onCalendarAdd: () => undefined,
      loading: true,
      connection: "online",
    }));
    expect(html).not.toContain('class="mobile-quick-add"');
  });

  it("keeps the float hidden by default and reserves extra space only for Calendar", () => {
    const css = readFileSync(new URL("../app/lifeos.css", import.meta.url), "utf8");
    expect(css).toContain("html body .app-shell .mobile-quick-add { display: none; }");
    expect(css).toContain('app-shell:is([data-active-view="week"], [data-active-view="upcoming"]) .mobile-quick-add');
    expect(css).toContain("padding-bottom: calc(var(--m-bottom) + 24px);");
    expect(css).toContain("padding-bottom: calc(var(--m-bottom) + 94px);");
  });
});
