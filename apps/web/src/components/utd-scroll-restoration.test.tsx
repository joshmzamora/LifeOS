/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UtdHub } from "./utd-hub";

vi.mock("./utd-campus-panel", () => ({ UtdCampusPanel: () => null }));
vi.mock("@/lib/storage/profile-storage", () => ({
  profileLocalStorage: () => ({ setItem: vi.fn() }),
  profileSessionStorage: () => ({
    getItem: () => JSON.stringify({ dining: 120, gym: 360, hours: 240 }),
    setItem: vi.fn(),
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
