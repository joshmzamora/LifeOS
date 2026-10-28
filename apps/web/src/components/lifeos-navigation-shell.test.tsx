import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AppView } from "./navigation";
import { readSource } from "@/test/read-source";
import { LifeOSNavigationShell } from "./lifeos-navigation-shell";

vi.mock("./navigation", () => ({ Navigation: () => null }));
vi.mock("./appearance-quick-toggle", () => ({ AppearanceQuickToggle: () => null }));

describe("Calendar-only mobile quick add", () => {
  it("keeps To Do entry inside class lists and routes the sidebar shortcut there", () => {
    const css = readSource(import.meta.url, "../app/styles/product.css");
    const shell = readSource(import.meta.url, "./lifeos-navigation-shell.tsx");
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    const todo = readSource(import.meta.url, "./simple-todo-task-document.tsx");
    expect(css).toContain(".simple-todo-view_view .todo-inline-entry textarea");
    expect(css).not.toContain(".simple-todo-view_view .simple-todo-view_commandBar { margin-bottom: 10px; }");
    expect(todo).toContain('appearance="inline"');
    expect(shell).not.toContain("lifeos:focus-todo-composer");
    expect(app).toContain('window.dispatchEvent(new Event("lifeos:focus-todo-composer"))');
  });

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
    const css = readSource(import.meta.url, "../app/lifeos.css");
    expect(css).toContain("html body .app-shell .mobile-quick-add { display: none; }");
    expect(css).toContain('app-shell:is([data-active-view="week"], [data-active-view="upcoming"]) .mobile-quick-add');
    expect(css).toContain("padding-bottom: calc(var(--m-bottom) + 24px);");
    expect(css).toContain("padding-bottom: calc(var(--m-bottom) + 94px);");
  });
});
