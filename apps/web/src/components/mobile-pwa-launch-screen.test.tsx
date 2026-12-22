// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobilePwaLaunchScreen } from "./mobile-pwa-launch-screen";
import { readSource } from "@/test/read-source";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  sessionStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Mobile PWA launch screen", () => {
  it("does not wait for the remote workspace before revealing navigation", () => {
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    expect(app).toMatch(/<MobilePwaLaunchScreen ready=\{navigationReady && preferencesReady\} \/>/);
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
    await act(async () => { vi.advanceTimersByTime(260); });
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("turns the word over once per launch of the installed app, shows the app inside it, and lets a tap skip the rest", async () => {
    document.documentElement.dataset.lifeosStandalone = "true";
    document.documentElement.style.setProperty("--t-open", "1200ms");
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("innerWidth", 393);
    const open = async () => {
      await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: true })));
      await act(async () => { vi.advanceTimersByTime(0); });
      return host.querySelector<HTMLElement>(".lifeos-launch-screen")!;
    };
    try {
      let splash = await open();
      expect(splash.hasAttribute("data-opening")).toBe(true);
      await act(async () => { vi.advanceTimersByTime(1_200); });
      expect(host.querySelector(".lifeos-launch-screen")).toBeNull();

      await act(async () => root.render(null));
      splash = await open();
      expect(splash.hasAttribute("data-leaving"), "a reload only fades").toBe(true);

      sessionStorage.clear();
      await act(async () => root.render(null));
      splash = await open();
      await act(async () => { splash.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
      expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
    } finally {
      delete document.documentElement.dataset.lifeosStandalone;
      document.documentElement.removeAttribute("style");
      sessionStorage.clear();
    }
  });

  it("fails open instead of trapping the app behind a stalled loading state", async () => {
    await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: false })));
    await act(async () => { vi.advanceTimersByTime(7_000); });
    expect(host.querySelector('[role="status"]')).toBeNull();
    await act(async () => { vi.advanceTimersByTime(260); });
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
  });
});
