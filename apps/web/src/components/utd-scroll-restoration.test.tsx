/** @vitest-environment jsdom */
import { act, Activity } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UtdHub } from "./utd-hub";

vi.mock("./utd-campus-panel", () => ({ UtdCampusPanel: () => null }));
const session = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/storage/profile-storage", () => ({
  profileLocalStorage: () => ({ setItem: vi.fn() }),
  profileSessionStorage: () => ({
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => { session.set(key, value); },
  }),
}));

let host: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let writes: number[];

function nextFrame() {
  const batch = [...frames.entries()];
  for (const [id, callback] of batch) {
    if (frames.delete(id)) callback(performance.now());
  }
}

beforeEach(async () => {
  session.clear();
  session.set("lifeos.utd-scroll.v1", JSON.stringify({ dining: 120, gym: 360, hours: 240 }));
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  frames = new Map();
  let nextId = 0;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
    const id = ++nextId;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => { frames.delete(id); });
  window.history.replaceState({}, "", "#dining");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(<UtdHub />); });
  writes = [];
  const content = host.querySelector('[role="region"]')!;
  Object.defineProperty(content, "scrollTop", { configurable: true, set: value => { writes.push(value); }, get: () => writes.at(-1) ?? 0 });
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("never restores the previous tab after switching between animation frames", async () => {
  await act(async () => { nextFrame(); });
  expect(writes).toEqual([120]);
  writes.length = 0;
  await act(async () => {
    window.history.replaceState({}, "", "#gym");
    window.dispatchEvent(new Event("lifeos:utd-route"));
  });
  await act(async () => { nextFrame(); nextFrame(); vi.advanceTimersByTime(150); });
  expect(writes.length).toBeGreaterThan(0);
  expect(writes.every(value => value === 360)).toBe(true);
});

it("cancels the second frame and settle timer when leaving the UTD surface", async () => {
  await act(async () => { nextFrame(); });
  expect(frames.size).toBe(1);
  await act(async () => { root.render(null); });
  expect(frames.size).toBe(0);
  writes.length = 0;
  await act(async () => { nextFrame(); vi.advanceTimersByTime(150); });
  expect(writes).toEqual([]);
});

it("remembers the latest scroll position each time the hub is hidden mid-scroll", async () => {
  const show = (mode: "visible" | "hidden") => act(async () => { root.render(<Activity mode={mode}><UtdHub /></Activity>); });
  await show("visible");
  const content = host.querySelector<HTMLElement>('[role="region"]')!;
  const scrollTo = async (top: number) => {
    content.scrollTop = top;
    await act(async () => { content.dispatchEvent(new Event("scroll")); });
  };

  for (const top of [500, 700]) {
    // Tapping another tab while the page still glides leaves the save timer pending.
    await scrollTo(top);
    await show("hidden");
    content.scrollTop = 0;
    await show("visible");
    await act(async () => { nextFrame(); nextFrame(); vi.advanceTimersByTime(150); });
    expect(content.scrollTop).toBe(top);
  }
});

it("doesn't save where the browser put a shorter section as where it was left", async () => {
  await act(async () => { nextFrame(); nextFrame(); vi.advanceTimersByTime(150); });
  const content = host.querySelector('[role="region"]')!;
  await act(async () => {
    window.history.replaceState({}, "", "#gym");
    window.dispatchEvent(new Event("lifeos:utd-route"));
  });
  // Gym is too short for Dining's position, so the browser moves the page and says so before the next frame.
  content.scrollTop = 391;
  await act(async () => { content.dispatchEvent(new Event("scroll")); });
  await act(async () => { nextFrame(); nextFrame(); vi.advanceTimersByTime(150); });
  expect(content.scrollTop).toBe(360);
  // From here on it is the reader who scrolls.
  content.scrollTop = 80;
  await act(async () => { content.dispatchEvent(new Event("scroll")); nextFrame(); });
  vi.advanceTimersByTime(150);
  expect(JSON.parse(session.get("lifeos.utd-scroll.v1")!).gym).toBe(80);
});

it("writes once after a swipe and flushes an interrupted swipe on pagehide", async () => {
  await act(async () => { nextFrame(); nextFrame(); vi.advanceTimersByTime(150); });
  const content = host.querySelector('[role="region"]')!;
  const saves = vi.spyOn(session, "set");
  for (let top = 10; top <= 600; top += 10) {
    content.scrollTop = top;
    content.dispatchEvent(new Event("scroll"));
    nextFrame();
    vi.advanceTimersByTime(16);
  }
  expect(saves).not.toHaveBeenCalled();
  vi.advanceTimersByTime(150);
  expect(saves).toHaveBeenCalledTimes(1);
  expect(JSON.parse(session.get("lifeos.utd-scroll.v1")!).dining).toBe(600);
  content.scrollTop = 650;
  content.dispatchEvent(new Event("scroll"));
  window.dispatchEvent(new Event("pagehide"));
  vi.advanceTimersByTime(150);
  expect(saves).toHaveBeenCalledTimes(2);
  expect(JSON.parse(session.get("lifeos.utd-scroll.v1")!).dining).toBe(650);
});

it("returns to a section left at the top without a delayed scroll reset", async () => {
  await act(async () => { nextFrame(); nextFrame(); vi.advanceTimersByTime(150); });
  await act(async () => {
    window.history.replaceState({}, "", "#gym");
    window.dispatchEvent(new Event("lifeos:utd-route"));
  });
  const content = host.querySelector('[role="region"]')!;
  content.scrollTop = 0;
  content.dispatchEvent(new Event("scroll"));
  await act(async () => {
    window.history.replaceState({}, "", "#dining");
    window.dispatchEvent(new Event("lifeos:utd-route"));
  });
  writes.length = 0;
  await act(async () => {
    window.history.replaceState({}, "", "#gym");
    window.dispatchEvent(new Event("lifeos:utd-route"));
  });
  await act(async () => { nextFrame(); nextFrame(); vi.advanceTimersByTime(150); });
  expect(writes).toEqual([0]);
});
