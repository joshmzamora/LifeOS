// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePwaLaunchScreen } from "./mobile-pwa-launch-screen";
import { readSource } from "@/test/read-source";

/** jsdom has no AnimationEvent, so React listens for the older name there. */
const ENDED = "webkitAnimationEnd";
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  sessionStorage.clear();
  document.documentElement.style.setProperty("--t-state", "220ms");
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.documentElement.removeAttribute("data-lifeos-new");
  document.querySelector(".workspace")?.remove();
  delete document.documentElement.dataset.lifeosLaunch;
  document.documentElement.removeAttribute("style");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Mobile PWA launch screen", () => {
  it("does not wait for the remote workspace before revealing navigation", () => {
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    expect(app).toMatch(/<MobilePwaLaunchScreen ready=\{navigationReady && preferencesReady\} onOpened=\{askWho\} \/>/);
  });

  it("opens the first profile question without waiting for navigation or a splash timer", async () => {
    document.documentElement.setAttribute("data-lifeos-new", "");
    const onOpened = vi.fn();
    await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: false, onOpened })));
    expect(onOpened).toHaveBeenCalledTimes(1);
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
  });

  it("renders a branded startup status while the workspace is still loading", async () => {
    await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: false })));
    expect(host.querySelector('[role="status"][aria-label="Opening Pod"]')).toBeTruthy();
    expect(host.textContent).toContain("Opening workspace");
  });

  it("starts fading without a minimum delay when saved data is ready", async () => {
    await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: false })));
    await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: true })));
    await act(async () => { vi.advanceTimersByTime(0); });
    const splash = host.querySelector(".lifeos-launch-screen");
    expect(splash?.hasAttribute("data-leaving")).toBe(true);
    expect(splash?.getAttribute("aria-hidden")).toBe("true");
    expect(host.querySelector('[role="status"]')).toBeNull();
    await act(async () => { vi.advanceTimersByTime(220); });
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("plays once per launch of the installed app, lets a tap skip it, and tells the app when it is over", async () => {
    const root_ = document.documentElement;
    root_.style.setProperty("--t-launch", "900ms");
    vi.stubGlobal("innerWidth", 393);
    const onOpened = vi.fn();
    const open = async (launch: "first" | "again") => {
      await act(async () => root.render(null));
      root_.dataset.lifeosLaunch = launch;
      await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: true, onOpened })));
      await act(async () => { vi.advanceTimersByTime(0); });
      return host.querySelector<HTMLElement>(".lifeos-launch-screen")!;
    };
    let splash = await open("first");
    expect(splash.hasAttribute("data-opening")).toBe(true);
    // app/layout.tsx reads this before the next page is painted.
    expect(sessionStorage.getItem("lifeos.opened.v1")).toBe("1");
    expect(onOpened).not.toHaveBeenCalled();
    await act(async () => { splash.querySelector("svg")!.dispatchEvent(new Event(ENDED, { bubbles: true })); });
    expect(onOpened, "the word ends before the whole does").not.toHaveBeenCalled();
    await act(async () => { splash.dispatchEvent(new Event(ENDED, { bubbles: true })); });
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
    expect(onOpened).toHaveBeenCalledTimes(1);
    expect(root_.dataset.lifeosLaunch).toBeUndefined();

    splash = await open("again");
    expect(splash.hasAttribute("data-leaving"), "a reload only fades").toBe(true);

    await open("first");
    await act(async () => { vi.advanceTimersByTime(1_900); });
    expect(host.querySelector(".lifeos-launch-screen"), "also when the animation never plays").toBeNull();

    splash = await open("first");
    await act(async () => { splash.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
  });

  it("stays until the first screen's own code has arrived, and not for a banner", async () => {
    const workspace = Object.assign(document.createElement("main"), { className: "workspace" });
    document.body.append(workspace);
    HTMLElement.prototype.getClientRects = () => [{}] as unknown as DOMRectList;
    const add = (className: string) => act(async () => { workspace.append(Object.assign(document.createElement("div"), { className, textContent: "Gym" })); });
    try {
      await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: true })));
      await add("lifeos-workspace-banner");
      await act(async () => { vi.advanceTimersByTime(500); });
      expect(host.querySelector('[role="status"]')).toBeTruthy();
      await add("view");
      await act(async () => { vi.advanceTimersByTime(0); });
      expect(host.querySelector('[role="status"]')).toBeNull();
    } finally { Reflect.deleteProperty(HTMLElement.prototype, "getClientRects"); }
  });

  it("fails open instead of trapping the app behind a stalled loading state", async () => {
    await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: false })));
    await act(async () => { vi.advanceTimersByTime(7_000); });
    expect(host.querySelector('[role="status"]')).toBeNull();
    await act(async () => { vi.advanceTimersByTime(220); });
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
  });
});
