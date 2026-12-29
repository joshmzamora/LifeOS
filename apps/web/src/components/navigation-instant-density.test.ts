// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { restoreScroll } from "@/lib/navigation/restore-scroll";
import { prepareOnPress, shareViewLoad, settleViewPreload, schedulePrimaryViewPreloads } from "@/lib/navigation/view-preload";

describe("instant navigation and compact shared layout", () => {
  it("treats successful and failed background view preloads as best-effort", async () => {
    await expect(settleViewPreload(Promise.resolve({ default: "loaded" }))).resolves.toBeUndefined();
    await expect(settleViewPreload(Promise.reject(new Error("offline chunk unavailable")))).resolves.toBeUndefined();
  });
  it("uses the first idle slot for a different section when Gym is already open", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const preload = vi.fn();
    try {
      const cancel = schedulePrimaryViewPreloads(["gym", "dining"], preload,
        (view, section) => view === "utd" && section === "gym");
      vi.advanceTimersByTime(500);
      expect(preload).toHaveBeenCalledWith("utd", "dining");
      vi.runAllTimers();
      expect(preload).toHaveBeenCalledTimes(1);
      cancel();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
  it("defers optional chunks until a real idle window and cancels startup work on interaction", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const preload = vi.fn();
    try {
      const cancel = schedulePrimaryViewPreloads(["gym", "chores", "dining"], preload);
      vi.advanceTimersByTime(400);
      expect(preload).not.toHaveBeenCalled();

      // Touching a tab near the end of startup must leave the main thread clear.
      window.dispatchEvent(new Event("pointerdown"));
      vi.advanceTimersByTime(499);
      expect(preload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(preload).toHaveBeenCalledTimes(1);
      expect(preload).toHaveBeenCalledWith("utd", "gym");
      vi.advanceTimersByTime(849);
      expect(preload).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(preload).toHaveBeenCalledTimes(2);
      expect(preload).toHaveBeenLastCalledWith("roommates");
      vi.runAllTimers();
      expect(preload).toHaveBeenCalledTimes(3);
      expect(preload).toHaveBeenLastCalledWith("utd", "dining");
      cancel();

      const custom = vi.fn();
      const stopCustom = schedulePrimaryViewPreloads(["todo", "dining"], custom);
      vi.runAllTimers();
      expect(custom.mock.calls).toEqual([["todo"], ["utd", "dining"]]);
      stopCustom();

      const neverPreload = vi.fn();
      const stop = schedulePrimaryViewPreloads(["chores"], neverPreload);
      stop();
      vi.runAllTimers();
      expect(neverPreload).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("waits through nested momentum scrolling and preserves the gap after a tap", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const preload = vi.fn();
    const stop = schedulePrimaryViewPreloads(["dining", "gym"], preload);
    try {
      for (let frame = 0; frame < 8; frame++) {
        vi.advanceTimersByTime(125);
        document.body.dispatchEvent(new Event("scroll"));
      }
      vi.advanceTimersByTime(499);
      expect(preload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(preload.mock.calls).toEqual([["utd", "dining"]]);
      window.dispatchEvent(new Event("pointerdown"));
      vi.advanceTimersByTime(849);
      expect(preload).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(preload).toHaveBeenLastCalledWith("utd", "gym");
      window.dispatchEvent(new Event("pointerdown"));
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("cancels a queued idle preload when the user switches tabs", () => {
    vi.useFakeTimers();
    const idle = vi.fn(() => 42);
    const cancelIdle = vi.fn();
    vi.stubGlobal("requestIdleCallback", idle);
    vi.stubGlobal("cancelIdleCallback", cancelIdle);
    const preload = vi.fn();
    try {
      const cancel = schedulePrimaryViewPreloads(["gym", "chores", "dining"], preload);
      vi.advanceTimersByTime(500);
      expect(idle).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new Event("lifeos:core-view-changed"));
      expect(cancelIdle).toHaveBeenCalledWith(42);
      expect(preload).not.toHaveBeenCalled();
      cancel();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("restores view scroll positions without smooth animated transitions", () => {
    const workspace = document.createElement("div");
    workspace.scrollTo = vi.fn();
    const page = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      const cancel = restoreScroll(workspace, 320, 10);
      cancel?.();
      expect(page).toHaveBeenCalledWith({ top: 10, behavior: "instant" });
      expect(workspace.scrollTo).toHaveBeenCalledWith({ top: 320, behavior: "instant" });
    } finally { page.mockRestore(); }
  });
});

it("shares a chunk between intent and render and retries after offline failure", async () => {
  const chunk = { default: "view" };
  const fetchModule = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(chunk);
  const load = shareViewLoad(fetchModule);
  const first = load();
  expect(load()).toBe(first);
  await settleViewPreload(first);
  expect(fetchModule).toHaveBeenCalledTimes(1);
  const retry = load();
  expect(await retry).toBe(chunk);
  expect(load()).toBe(retry);
  expect(fetchModule).toHaveBeenCalledTimes(2);
});

it("warms custom dock screens in order without loading the ocean in the background", () => {
  vi.useFakeTimers();
  vi.stubGlobal("requestIdleCallback", undefined);
  const preload = vi.fn();
  const stop = schedulePrimaryViewPreloads(["hours", "tide", "home", "settings"], preload);
  try {
    vi.runAllTimers();
    expect(preload.mock.calls).toEqual([["utd", "hours"], ["home"], ["settings"]]);
  } finally {
    stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it("only prepares enabled primary presses and activation keys, and respects Data Saver", () => {
  const prepare = vi.fn();
  const { onPointerDownCapture: press, onKeyDownCapture: key } = prepareOnPress(prepare);
  const currentTarget = document.createElement("button");
  const primary = { button: 0, isPrimary: true, currentTarget };
  press({ ...primary, button: 2 });
  press({ ...primary, isPrimary: false });
  currentTarget.disabled = true;
  press(primary);
  currentTarget.disabled = false;
  key({ key: "Tab", repeat: false });
  key({ key: " ", repeat: true });
  expect(prepare).not.toHaveBeenCalled();
  try {
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    press(primary);
    key({ key: "Enter", repeat: false });
    expect(prepare).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
  press(primary);
  key({ key: "Enter", repeat: false });
  key({ key: " ", repeat: false });
  expect(prepare).toHaveBeenCalledTimes(3);
});
