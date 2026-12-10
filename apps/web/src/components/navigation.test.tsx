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
  act(() => root.render(createElement(Navigation, { activeView: "upcoming", onChange, onUtdShortcut })));
  const button = (view: AppView) => {
    const element = host.querySelector<HTMLButtonElement>('button[data-view="' + view + '"]');
    if (!element) throw new Error("Missing tab: " + view);
    return element;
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

describe("daily-first primary navigation", () => {
  it("shows Upcoming, To Do, Dining and More with one selected destination", () => {
    const cases: Array<[AppView, string]> = [
      ["week", "upcoming"], ["upcoming", "upcoming"], ["todo", "todo"],
      ["roommates", "more"], ["utd", "utd"], ["more", "more"], ["settings", "more"],
    ];
    for (const [activeView, expected] of cases) {
      const html = renderToStaticMarkup(createElement(Navigation, { activeView, onChange: () => undefined }));
      const doc = new DOMParser().parseFromString(html, "text/html");
      const buttons = Array.from(doc.querySelectorAll("button"));
      expect(buttons.map(button => button.getAttribute("aria-label"))).toEqual(["Upcoming", "To Do", "Dining", "More"]);
      const active = buttons.filter(button => button.getAttribute("aria-current") === "page");
      expect(active).toHaveLength(1);
      expect(active[0]?.getAttribute("data-view")).toBe(expected);
      expect(active[0]?.getAttribute("data-section")).toBe("");
      expect(active[0]?.getAttribute("data-active")).toBe("true");
      expect(doc.querySelector(".lifeos-utd-shortcuts")).toBeNull();
    }
  });

  it("switches on touch release without a duplicate Safari click", () => {
    const onChange = vi.fn();
    const nav = mountNav(onChange);
    try {
      const todo = nav.button("todo");
      touch(todo, "pointerdown", 160, 600);
      touch(todo, "pointerup", 160, 600);
      expect(onChange).toHaveBeenCalledExactlyOnceWith("todo");
      act(() => todo.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })));
      expect(onChange).toHaveBeenCalledTimes(1);
    } finally { nav.cleanup(); }
  });

  it("opens Dining directly with one touch or click and no menu", () => {
    const onChange = vi.fn();
    const onShortcut = vi.fn();
    const nav = mountNav(onChange, onShortcut);
    try {
      const dining = nav.button("utd");
      touch(dining, "pointerdown", 240, 600);
      touch(dining, "pointerup", 240, 600);
      expect(onShortcut).toHaveBeenCalledExactlyOnceWith("dining");
      expect(onChange).not.toHaveBeenCalled();
      act(() => dining.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })));
      expect(onShortcut).toHaveBeenCalledTimes(1);
      act(() => dining.click());
      expect(onShortcut).toHaveBeenCalledTimes(2);
      expect(document.querySelector(".lifeos-utd-shortcuts")).toBeNull();
    } finally { nav.cleanup(); }
  });

  it("retains swipe between tabs while ignoring page scrolling", () => {
    const onChange = vi.fn();
    const nav = mountNav(onChange);
    try {
      const upcoming = nav.button("upcoming");
      touch(upcoming, "pointerdown", 180, 600);
      touch(upcoming, "pointerup", 95, 600);
      expect(onChange).toHaveBeenCalledExactlyOnceWith("todo");
      onChange.mockClear();
      touch(upcoming, "pointerdown", 180, 600);
      touch(upcoming, "pointerup", 180, 555);
      expect(onChange).not.toHaveBeenCalled();
      touch(upcoming, "pointerdown", 180, 600);
      act(() => upcoming.dispatchEvent(new Event("pointercancel", { bubbles: true })));
      touch(upcoming, "pointerup", 180, 600);
      expect(onChange).not.toHaveBeenCalled();
    } finally { nav.cleanup(); }
  });

  it("shows the basic Calendar, Gym, Chores and Dining dock with a profile avatar", () => {
    const onOpenProfiles = vi.fn();
    const html = renderToStaticMarkup(createElement(Navigation, {
      activeView: "utd", onChange: () => undefined, basic: true, profileName: "Josh", onOpenProfiles,
    }));
    const doc = new DOMParser().parseFromString(html, "text/html");
    const buttons = Array.from(doc.querySelectorAll("button"));
    expect(doc.querySelector("nav")?.getAttribute("data-basic-nav")).toBe("true");
    expect(buttons.map(button => button.getAttribute("aria-label"))).toEqual(
      ["Calendar", "Gym", "Chores", "Dining", "Switch profile, current profile Josh"]);
    expect(doc.querySelector(".lifeos-profile-avatar-dot")?.textContent).toBe("Josh");
  });

  it("opens Gym and Dining sections from the basic dock", () => {
    const onChange = vi.fn();
    const onShortcut = vi.fn();
    const host = document.createElement("div");
    host.className = "mobile-nav-wrap";
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      act(() => root.render(createElement(Navigation, {
        activeView: "upcoming", onChange, onUtdShortcut: onShortcut, basic: true, profileName: "Arav",
      })));
      const gym = host.querySelector<HTMLButtonElement>('button[data-section="gym"]');
      const dining = host.querySelector<HTMLButtonElement>('button[data-section="dining"]');
      act(() => gym?.click());
      expect(onShortcut).toHaveBeenCalledWith("gym");
      act(() => dining?.click());
      expect(onShortcut).toHaveBeenCalledWith("dining");
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      act(() => root.unmount());
      host.remove();
    }
  });

  it("supports arrow, Home and End keys and direct mouse navigation", () => {
    const onChange = vi.fn();
    const nav = mountNav(onChange);
    try {
      const first = nav.button("upcoming");
      first.focus();
      act(() => first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(nav.button("todo"));
      act(() => nav.button("todo").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(nav.button("more"));
      act(() => nav.button("more").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(nav.button("upcoming"));
      act(() => nav.button("upcoming").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })));
      expect(document.activeElement).toBe(nav.button("more"));
      act(() => nav.button("more").click());
      expect(onChange).toHaveBeenCalledWith("more");
    } finally { nav.cleanup(); }
  });
});
