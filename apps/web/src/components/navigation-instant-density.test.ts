// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { readSource } from "@/test/read-source";
import { settleViewPreload, schedulePrimaryViewPreloads } from "@/lib/navigation/view-preload";

describe("instant navigation and compact shared layout", () => {
  it("treats successful and failed background view preloads as best-effort", async () => {
    await expect(settleViewPreload(Promise.resolve({ default: "loaded" }))).resolves.toBeUndefined();
    await expect(settleViewPreload(Promise.reject(new Error("offline chunk unavailable")))).resolves.toBeUndefined();
  });
  it("defers optional chunks until a real idle window and cancels startup work on interaction", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const preload = vi.fn();
    try {
      const cancel = schedulePrimaryViewPreloads(preload);
      vi.advanceTimersByTime(3_000);
      expect(preload).not.toHaveBeenCalled();

      // Touching a tab near the end of startup must leave the main thread clear.
      window.dispatchEvent(new Event("pointerdown"));
      vi.advanceTimersByTime(4_999);
      expect(preload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(preload).toHaveBeenCalledTimes(1);
      expect(preload).toHaveBeenCalledWith("roommates");
      vi.advanceTimersByTime(1_499);
      expect(preload).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(preload).toHaveBeenCalledTimes(2);
      expect(preload).toHaveBeenLastCalledWith("utd");
      cancel();

      const neverPreload = vi.fn();
      const stop = schedulePrimaryViewPreloads(neverPreload);
      stop();
      vi.runAllTimers();
      expect(neverPreload).not.toHaveBeenCalled();
    } finally {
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
      const cancel = schedulePrimaryViewPreloads(preload);
      vi.advanceTimersByTime(5_000);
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
    const hook = readSource(import.meta.url, "../lib/hooks/use-app-navigation.ts");
    expect(hook).toContain('behavior: "instant" as ScrollBehavior');
  });
});
