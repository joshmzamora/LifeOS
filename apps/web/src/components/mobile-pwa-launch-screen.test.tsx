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
    expect(host.querySelector('[role="status"][aria-label="Opening LifeOS"]')).toBeTruthy();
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

  it("fails open instead of trapping the app behind a stalled loading state", async () => {
    await act(async () => root.render(createElement(MobilePwaLaunchScreen, { ready: false })));
    await act(async () => { vi.advanceTimersByTime(7_000); });
    expect(host.querySelector('[role="status"]')).toBeNull();
    await act(async () => { vi.advanceTimersByTime(260); });
    expect(host.querySelector(".lifeos-launch-screen")).toBeNull();
  });
});
