// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createDockLens } from "@/lib/pwa/dock-lens";
import type { TabKey } from "@/lib/preferences/preferences";
import { Navigation, ProfileCorner, tabFor, type AppView, type UtdSection } from "./navigation";

vi.mock("@/lib/navigation/view-preload", () => ({ preloadLifeOSView: vi.fn() }));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

function mount(activeView: AppView, onChange = vi.fn(), onUtdShortcut = vi.fn<(section: UtdSection) => void>()) {
  const host = document.createElement("div");
  host.className = "mobile-nav-wrap";
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => root.render(createElement(Navigation, { activeView, onChange, onUtdShortcut, profileName: "Joel" })));
  const button = (name: string) => [...host.querySelectorAll("button")].find((item) => item.getAttribute("aria-label")?.startsWith(name))!;
  return { host, button, onChange, onUtdShortcut, cleanup: () => { act(() => root.unmount()); host.remove(); } };
}

function touch(button: HTMLButtonElement, type: string, x: number, y: number) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, { pointerType: { value: "touch" }, pointerId: { value: 1 }, clientX: { value: x }, clientY: { value: y } });
  act(() => button.dispatchEvent(event));
}

describe("navigation", () => {
  it("shows the same five tabs for every profile, and nothing else", () => {
    const html = renderToStaticMarkup(createElement(Navigation, { activeView: "upcoming", onChange: () => undefined, onUtdShortcut: () => undefined, profileName: "Arav" }));
    const labels = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("button")].map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual(["Events", "Gym", "Chores", "Dining", "Tide"]);
  });

  it("maps every screen to one tab; More screens belong to the profile button", () => {
    expect(tabFor("upcoming", "dining")).toBe("calendar");
    expect(tabFor("utd", "gym")).toBe("gym");
    expect(tabFor("utd", "dining")).toBe("dining");
    expect(tabFor("roommates", "dining")).toBe("chores");
    expect(tabFor("tide", "dining")).toBe("tide");
    for (const [view, section] of [["todo", "dining"], ["settings", "dining"], ["utd", "hours"]] as const) expect(tabFor(view, section)).toBe("more");
  });

  it("switches on touch release without a duplicate Safari click, and routes Gym and Dining as sections", () => {
    const nav = mount("upcoming");
    try {
      const chores = nav.button("Chores");
      touch(chores, "pointerdown", 160, 600);
      touch(chores, "pointerup", 160, 600);
      expect(nav.onChange).toHaveBeenCalledExactlyOnceWith("roommates");
      act(() => chores.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })));
      expect(nav.onChange).toHaveBeenCalledTimes(1);
      act(() => nav.button("Gym").click());
      act(() => nav.button("Dining").click());
      expect(nav.onUtdShortcut.mock.calls).toEqual([["gym"], ["dining"]]);
    } finally { nav.cleanup(); }
  });

  it("targets the chosen tab before the route handler can suspend", () => {
    const nav = mount("upcoming");
    const lens = nav.host.querySelector<HTMLElement>(".nav-lens")!;
    const dining = nav.button("Dining");
    Object.defineProperties(dining.closest("[data-slot]")!, { offsetLeft: { value: 210 }, offsetWidth: { value: 70 } });
    const positions: string[] = [];
    nav.onUtdShortcut.mockImplementation(() => { positions.push(lens.style.transform); });
    try {
      touch(dining, "pointerdown", 240, 600);
      expect(positions).toEqual([]);
      touch(dining, "pointerup", 240, 600);
      expect(positions).toEqual(["translateX(210px)"]);
    } finally { nav.cleanup(); }
  });

  it("keeps a glide through route confirmation and retargets from the rendered position", () => {
    const bar = document.createElement("nav");
    const lens = document.createElement("span");
    const slot = (left: number) => Object.defineProperties(document.createElement("span"), {
      offsetLeft: { value: left }, offsetWidth: { value: 70 },
    });
    const cancel = vi.fn();
    const animate = vi.fn(() => ({ cancel, playState: "running" }));
    Object.defineProperties(lens, { animate: { value: animate }, offsetWidth: { value: 70 } });
    const rect = vi.spyOn(lens, "getBoundingClientRect").mockReturnValue(new DOMRect(34, 0, 70, 40));
    const dock = createDockLens(bar, lens);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    try {
      dock.moveTo(slot(0));
      dock.moveTo(slot(210));
      dock.moveTo(slot(210), false);
      dock.moveTo(slot(210));
      expect(animate).toHaveBeenCalledOnce();
      expect(cancel).not.toHaveBeenCalled();
      expect(rect).not.toHaveBeenCalled();
      dock.moveTo(slot(70));
      expect(cancel).toHaveBeenCalledOnce();
      expect(rect).toHaveBeenCalledOnce();
      expect(animate).toHaveBeenLastCalledWith(expect.arrayContaining([
        expect.objectContaining({ transform: "translateX(34px) scale(1)" }),
      ]), expect.anything());
      vi.stubGlobal("matchMedia", () => ({ matches: true }));
      dock.follow(130, [slot(70)]);
      dock.moveTo(slot(140));
      expect(animate).toHaveBeenCalledTimes(2);
      expect(lens.style.transform).toBe("translateX(140px)");
    } finally { vi.unstubAllGlobals(); }
  });

  it("opens the tab under a finger that slides along the bar, and nothing on a vertical or cancelled one", () => {
    const nav = mount("upcoming");
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    // Slots of 80px, as laid out on a phone.
    const slots = [...nav.host.querySelectorAll<HTMLElement>("[data-slot]")];
    slots.forEach((slot, index) => Object.defineProperties(slot, { offsetLeft: { value: index * 80 }, offsetWidth: { value: 80 } }));
    Object.defineProperty(nav.host.querySelector("nav"), "clientWidth", { value: 400 });
    Object.defineProperty(nav.host.querySelector(".nav-lens"), "offsetWidth", { value: 80 });
    try {
      const calendar = nav.button("Events");
      const slide = (x: number, y = 600, end = "pointerup") => {
        touch(calendar, "pointerdown", 40, 600);
        touch(calendar, "pointermove", (40 + x) / 2, (600 + y) / 2);
        touch(calendar, "pointermove", x, y);
        touch(calendar, end, x, y);
      };
      slide(200);
      expect(nav.onChange).toHaveBeenCalledExactlyOnceWith("roommates");
      slide(44, 500);
      slide(290, 600, "pointercancel");
      expect(nav.onChange).toHaveBeenCalledTimes(1);
      expect(nav.onUtdShortcut).not.toHaveBeenCalled();
      // Past the end is still the last tab.
      slide(440);
      expect(nav.onChange).toHaveBeenLastCalledWith("tide");
      expect(nav.host.querySelector("[data-under]")).toBeNull();
    } finally { nav.cleanup(); vi.unstubAllGlobals(); }
  });

  it("opens Profiles from the corner of the screen and sets the tab accent", () => {
    const nav = mount("roommates");
    const corner = document.body.appendChild(document.createElement("div"));
    const cornerRoot = createRoot(corner);
    act(() => cornerRoot.render(createElement(ProfileCorner, { profileName: "Joel", current: false })));
    const opened = vi.fn();
    window.addEventListener("lifeos:open-profiles", opened);
    try {
      expect(document.documentElement.dataset.lifeosTab).toBe("chores");
      act(() => corner.querySelector("button")!.click());
      expect(opened).toHaveBeenCalledTimes(1);
    } finally { window.removeEventListener("lifeos:open-profiles", opened); act(() => cornerRoot.unmount()); corner.remove(); nav.cleanup(); }
  });

  describe("editing tabs", () => {
    function editable(initial: TabKey[] = ["calendar", "gym", "chores", "dining"]) {
      const host = document.createElement("div");
      host.className = "mobile-nav-wrap";
      document.body.appendChild(host);
      const root = createRoot(host);
      let tabs = initial;
      const onChange = vi.fn();
      const draw = () => act(() => root.render(createElement(Navigation, {
        activeView: "upcoming", onChange, onUtdShortcut: vi.fn(), profileName: "Joel", tabs,
        onTabsChange: (next: TabKey[]) => { tabs = next; },
      })));
      draw();
      const button = (name: string) => [...host.querySelectorAll("button")].find((item) => item.getAttribute("aria-label")?.startsWith(name))!;
      const slots = () => [...host.querySelectorAll<HTMLElement>("[data-slot]")];
      // jsdom has no layout: give each tab a 60px slot in a row.
      const layOut = () => slots().forEach((slot, index) => { slot.getBoundingClientRect = () => ({ left: index * 60, top: 0, width: 60, height: 60 }) as DOMRect; });
      return { host, button, onChange, draw, layOut, tabs: () => tabs, cleanup: () => { act(() => root.unmount()); host.remove(); } };
    }
    const press = (target: Element, type: string, x: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { pointerType: { value: "touch" }, pointerId: { value: 1 }, button: { value: 0 }, clientX: { value: x }, clientY: { value: 30 } });
      act(() => { target.dispatchEvent(event); });
    };

    it("picks a tab up after a hold and drops it where the finger lets go, without opening it", () => {
      vi.useFakeTimers();
      const nav = editable();
      try {
        nav.layOut();
        const calendar = nav.button("Events");
        press(calendar, "pointerdown", 30);
        act(() => { vi.advanceTimersByTime(500); });
        expect(nav.button("Done") ?? nav.host.querySelector(".nav-editor")).toBeTruthy();
        press(calendar, "pointermove", 95);
        press(calendar, "pointermove", 150);
        press(calendar, "pointerup", 150);
        nav.draw();
        expect(nav.tabs()).toEqual(["gym", "chores", "calendar", "dining"]);
        expect(nav.onChange).not.toHaveBeenCalled();
      } finally { nav.cleanup(); vi.useRealTimers(); }
    });

    it("gives the focus back to a tab after Done or Escape", () => {
      const nav = editable();
      const edit = () => act(() => { nav.button("Gym").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
      const done = () => [...nav.host.querySelectorAll("button")].find((item) => item.textContent === "Done")!;
      try {
        edit();
        done().focus();
        act(() => done().click());
        expect(document.activeElement).toBe(nav.button("Events"));
        edit();
        done().focus();
        act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
        expect(nav.host.querySelector(".nav-editor")).toBeNull();
        expect(document.activeElement).toBe(nav.button("Events"));
      } finally { nav.cleanup(); }
    });

    it("slides or edits, never both, when a resting thumb drifts a little", () => {
      vi.useFakeTimers();
      const nav = editable();
      try {
        const gym = nav.button("Gym");
        press(gym, "pointerdown", 90);
        press(gym, "pointermove", 99);
        act(() => { vi.advanceTimersByTime(600); });
        press(gym, "pointerup", 99);
        expect(nav.host.querySelector(".nav-editor")).toBeNull();
        expect(nav.host.querySelector("[data-held], [data-under]")).toBeNull();
      } finally { nav.cleanup(); vi.useRealTimers(); }
    });

    it("does not start editing when the finger swipes or lifts early", () => {
      vi.useFakeTimers();
      const nav = editable();
      try {
        press(nav.button("Gym"), "pointerdown", 90);
        press(nav.button("Gym"), "pointermove", 130);
        act(() => { vi.advanceTimersByTime(600); });
        press(nav.button("Gym"), "pointerup", 130);
        press(nav.button("Chores"), "pointerdown", 150);
        press(nav.button("Chores"), "pointerup", 150);
        act(() => { vi.advanceTimersByTime(600); });
        expect(nav.host.querySelector(".nav-editor")).toBeNull();
      } finally { nav.cleanup(); vi.useRealTimers(); }
    });

    it("adds and removes tabs, moves them with the keyboard, and always keeps one", () => {
      const nav = editable(["calendar", "gym"]);
      try {
        act(() => { nav.button("Gym").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
        act(() => nav.button("Add Tide").click());
        nav.draw();
        expect(nav.tabs()).toEqual(["calendar", "gym", "tide"]);
        act(() => { nav.button("Tide, position 3").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true })); });
        nav.draw();
        expect(nav.tabs()).toEqual(["calendar", "tide", "gym"]);
        for (const name of ["Remove Events", "Remove Tide"]) { act(() => nav.button(name).click()); nav.draw(); }
        expect(nav.tabs()).toEqual(["gym"]);
        expect(nav.button("Remove Gym")).toBeUndefined();
      } finally { nav.cleanup(); }
    });
  });
});
