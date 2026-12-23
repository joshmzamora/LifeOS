// @vitest-environment jsdom
import { Activity, act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { trackerDayKey } from "./tracker-model";
import { markTrackerDoneForDate, readTrackerState, saveTrackerState } from "./tracker-storage";
import { useTrackerDashboardState } from "./use-tracker-dashboard-state";

let root: Root;
let dashboard: ReturnType<typeof useTrackerDashboardState>;
function Probe() {
  const state = useTrackerDashboardState();
  useEffect(() => { dashboard = state; });
  return null;
}
const render = (mode: "visible" | "hidden" = "visible") =>
  act(async () => root.render(<Activity mode={mode}><Probe /></Activity>));
const saved = (id: string) => readTrackerState().trackers.find(tracker => tracker.id === id);

it("does not restore Gym after it was removed during setup", () => {
  saveTrackerState({ trackers: [], setupComplete: true, version: 2 });
  markTrackerDoneForDate("gym", "2026-12-23");
  expect(readTrackerState().trackers).toEqual([]);
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // Frames run after effects settle, as they do in a browser.
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { queueMicrotask(() => callback(0)); return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  localStorage.clear();
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps a workout logged while the visited Track screen was hidden", async () => {
  const today = trackerDayKey();
  saveTrackerState({ trackers: [{ id: "gym", name: "Gym", category: "Health", type: "done", logs: {} }], setupComplete: true, version: 2 });
  await render();
  await render("hidden");
  markTrackerDoneForDate("gym", today);
  window.dispatchEvent(new Event("lifeos:tracker-updated"));
  await render("visible");
  expect(saved("gym")?.logs[today]).toBe(1);
  expect(dashboard.state.trackers[0].logs[today]).toBe(1);
});

it("logs to the new day when Track stays open past midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: new Date(2026, 11, 14, 23, 59, 30) });
  saveTrackerState({ trackers: [{ id: "water", name: "Water", category: "Health", type: "number", goal: 8, logs: { "2026-12-14": 6 } }], setupComplete: true, version: 2 });
  await render();
  expect(dashboard.today).toBe("2026-12-14");
  await act(async () => { vi.advanceTimersByTime(60_000); });
  expect(dashboard.today).toBe("2026-12-15");
  await act(async () => dashboard.setTodayValue("water", 1));
  expect(saved("water")?.logs).toEqual({ "2026-12-14": 6, "2026-12-15": 1 });
});

it("keeps a workout logged before Track was first set up", async () => {
  const today = trackerDayKey();
  markTrackerDoneForDate("gym", today);
  await render();
  expect(dashboard.state.setupComplete).toBe(false);
  await act(async () => dashboard.finishSetup(["gym", "water"]));
  expect(saved("gym")?.logs).toEqual({ [today]: 1 });
  expect(saved("water")?.logs).toEqual({});
});
