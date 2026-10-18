// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Navigation, type AppView, type UtdSection } from "./navigation";

vi.mock("@/lib/navigation/view-preload", () => ({ preloadLifeOSView: vi.fn() }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountNav(onChange: (view: AppView) => void, onUtdShortcut?: (section: UtdSection) => void) {
  const host = document.createElement("div");
  host.className = "mobile-nav-wrap";
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement(Navigation, { activeView: "week", onChange, onUtdShortcut })));
  const button = (view: AppView) => {
    const item = host.querySelector<HTMLButtonElement>(`button[data-view="${view}"]`);
    if (!item) throw new Error(`Missing tab: ${view}`);
    return item;
  };
  return { host, button, cleanup: () => { act(() => root.unmount()); host.remove(); } };
}

function touch(button: HTMLButtonElement, type: "pointerdown" | "pointerup" | "pointermove", x: number, y: number) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerType: { value: "touch" },
    pointerId: { value: 1 },
    clientX: { value: x },
    clientY: { value: y },
    button: { value: 0 },
  });
  act(() => button.dispatchEvent(event));
}

describe("primary navigation", () => {
  it("marks exactly one destination current, including secondary views", () => {
    const cases: Array<[AppView, string]> = [
      ["week", "week"], ["upcoming", "week"], ["todo", "todo"], ["roommates", "more"],
      ["utd", "utd"], ["more", "more"], ["settings", "more"],
    ];
    for (const [activeView, expected] of cases) {
      const html = renderToStaticMarkup(createElement(Navigation, { activeView, onChange: () => undefined }));
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      expect(html).toContain('data-destination-count="4"');
      expect(html).not.toContain('data-view="roommates"');
      expect(html).toContain(`data-view="${expected}" data-active="true" aria-current="page"`);
    }
  });

  it("switches on touch release without waiting for the generated click", () => {
    const onChange = vi.fn();
    const nav = mountNav(onChange);
    try {
      const todo = nav.button("todo");
      touch(todo, "pointerdown", 160, 600);
      touch(todo, "pointerup", 160, 600);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith("todo");

      // Safari synthesizes a click after touchend: don't navigate twice.
      act(() => todo.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })));
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally { nav.cleanup(); }
  });

  it("retains dock swipes and avoids switching for vertical drags", () => {
    const onChange = vi.fn();
    const nav = mountNav(onChange);
    try {
      const week = nav.button("week");
      touch(week, "pointerdown", 180, 600);
      touch(week, "pointerup", 95, 600);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith("todo");
      onChange.mockClear();

      touch(week, "pointerdown", 180, 600);
      touch(week, "pointerup", 180, 555);
      expect(onChange).not.toHaveBeenCalled();
    } finally { nav.cleanup(); }
  });

  it("keeps ordinary mouse and keyboard clicks working", () => {
    const onChange = vi.fn();
    const nav = mountNav(onChange);
    try {
      act(() => nav.button("more").click());
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith("more");
    } finally { nav.cleanup(); }
  });
  it("opens Gym, Hours, and Dining above UTD after a long press without navigating", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const onShortcut = vi.fn();
    const nav = mountNav(onChange, onShortcut);
    try {
      const utd = nav.button("utd");
      touch(utd, "pointerdown", 220, 610);
      act(() => vi.advanceTimersByTime(460));
      const shortcuts = document.querySelector<HTMLElement>(".lifeos-utd-shortcuts");
      expect(shortcuts).not.toBeNull();
      expect(shortcuts?.querySelectorAll("button")).toHaveLength(3);
      expect(shortcuts?.textContent).toContain("Gym");
      expect(shortcuts?.textContent).toContain("Hours");
      expect(shortcuts?.textContent).toContain("Dining");
      touch(utd, "pointerup", 220, 610);
      expect(onChange).not.toHaveBeenCalled();

      const hours = Array.from(shortcuts!.querySelectorAll("button")).find(button => button.textContent?.includes("Hours"));
      expect(hours).toBeDefined();
      act(() => hours!.click());
      expect(onShortcut).toHaveBeenCalledWith("hours");
      expect(document.querySelector(".lifeos-utd-shortcuts")).toBeNull();
    } finally {
      nav.cleanup();
      vi.useRealTimers();
    }
  });

  it("opens the UTD shortcuts on a double tap, while a single tap still navigates", () => {
    const onChange = vi.fn();
    const onShortcut = vi.fn();
    const nav = mountNav(onChange, onShortcut);
    try {
      const utd = nav.button("utd");
      touch(utd, "pointerdown", 220, 610);
      touch(utd, "pointerup", 220, 610);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith("utd");
      expect(document.querySelector(".lifeos-utd-shortcuts")).toBeNull();

      touch(utd, "pointerdown", 220, 610);
      touch(utd, "pointerup", 220, 610);
      expect(onChange).toHaveBeenCalledTimes(1);
      const shortcuts = document.querySelector<HTMLElement>(".lifeos-utd-shortcuts");
      expect(shortcuts).not.toBeNull();
      act(() => shortcuts?.querySelector<HTMLButtonElement>("button")?.click());
      expect(onShortcut).toHaveBeenCalledWith("gym");
    } finally { nav.cleanup(); }
  });

  it("makes UTD shortcuts keyboard-navigable, then returns focus to the trigger", () => {
    const nav = mountNav(vi.fn(), vi.fn());
    try {
      const utd = nav.button("utd");
      utd.focus();
      expect(utd.getAttribute("aria-label")).toContain("Gym, Hours, and Dining");
      expect(utd.getAttribute("aria-haspopup")).toBe("menu");
      act(() => utd.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true })));
      const menu = document.querySelector<HTMLElement>(".lifeos-utd-shortcuts");
      const buttons = Array.from(menu?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
      expect(menu?.getAttribute("role")).toBe("menu");
      expect(buttons).toHaveLength(3);
      expect(document.activeElement).toBe(buttons[0]);
      act(() => buttons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(buttons[1]);
      act(() => buttons[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(buttons[2]);
      act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
      expect(document.querySelector(".lifeos-utd-shortcuts")).toBeNull();
      expect(document.activeElement).toBe(utd);
    } finally { nav.cleanup(); }
  });

  it("keeps UTD quick actions onscreen in tight viewports and closes on focus leaving", () => {
    const nav = mountNav(vi.fn(), vi.fn());
    const oldHeight = window.innerHeight;
    try {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 160 });
      const utd = nav.button("utd");
      utd.getBoundingClientRect = () => ({ left: 20, right: 70, top: 12, bottom: 56, width: 50, height: 44, x: 20, y: 12, toJSON: () => ({}) });
      act(() => utd.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true })));
      const menu = document.querySelector<HTMLElement>(".lifeos-utd-shortcuts");
      expect(menu?.dataset.placement).toBe("below");
      expect(Number.parseFloat(menu?.style.top ?? "0")).toBeGreaterThanOrEqual(8);
      const outside = document.createElement("button");
      document.body.appendChild(outside);
      act(() => outside.focus());
      expect(document.querySelector(".lifeos-utd-shortcuts")).toBeNull();
      outside.remove();
    } finally {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: oldHeight });
      nav.cleanup();
    }
  });

  it("cancels the long press during scrolling and dismisses its menu with Escape", () => {
    vi.useFakeTimers();
    const nav = mountNav(vi.fn(), vi.fn());
    try {
      const utd = nav.button("utd");
      touch(utd, "pointerdown", 220, 610);
      touch(utd, "pointermove", 220, 580);
      act(() => vi.advanceTimersByTime(600));
      expect(document.querySelector(".lifeos-utd-shortcuts")).toBeNull();
      touch(utd, "pointerup", 220, 580);

      touch(utd, "pointerdown", 220, 610);
      act(() => vi.advanceTimersByTime(460));
      expect(document.querySelector(".lifeos-utd-shortcuts")).not.toBeNull();
      act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
      expect(document.querySelector(".lifeos-utd-shortcuts")).toBeNull();
      touch(utd, "pointerup", 220, 610);
    } finally {
      nav.cleanup();
      vi.useRealTimers();
    }
  });
});
