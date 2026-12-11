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
    const shell = readSource(import.meta.url, "./lifeos-navigation-shell.tsx");
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    const todo = readSource(import.meta.url, "./simple-todo-task-document.tsx");
    expect(todo).toContain('appearance="inline"');
    expect(shell).not.toContain("lifeos:focus-todo-composer");
    expect(app).toContain('window.dispatchEvent(new Event("lifeos:focus-todo-composer"))');
  });

  const screens: AppView[] = ["week", "upcoming", "todo", "roommates", "utd", "more", "settings"];

  it("keeps calendar creation hidden and retains the To Do shortcut", () => {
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

      expect(html.includes('class="mobile-quick-add"')).toBe(false);
      expect(html.includes('aria-label="Add calendar event"')).toBe(false);
      expect(html.includes('class="sidebar-add"')).toBe(activeView === "todo");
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
});
