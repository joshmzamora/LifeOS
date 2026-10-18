// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Navigation, type AppView } from "./navigation";

vi.mock("@/lib/navigation/view-preload", () => ({ preloadLifeOSView: vi.fn() }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mountNav(onChange: (view: AppView) => void) {
  const host = document.createElement("div");
  host.className = "mobile-nav-wrap";
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement(Navigation, { activeView: "week", onChange })));
  const button = (view: AppView) => {
    const item = host.querySelector<HTMLButtonElement>(`button[data-view="${view}"]`);
    if (!item) throw new Error(`Missing tab: ${view}`);
    return item;
  };
  return { host, button, cleanup: () => { act(() => root.unmount()); host.remove(); } };
}

function touch(button: HTMLButtonElement, type: "pointerdown" | "pointerup", x: number, y: number) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerType: { value: "touch" },
    pointerId: { value: 1 },
    clientX: { value: x },
    clientY: { value: y },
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
});
