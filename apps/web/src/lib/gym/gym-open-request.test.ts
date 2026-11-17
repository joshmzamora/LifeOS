// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { OPEN_GYM_EVENT, requestGymOpen, takePendingGymOpen } from "./gym-open-request";

afterEach(() => {
  takePendingGymOpen();
});

describe("first-open Gym intent", () => {
  it("keeps the selected routine when the Gym listener mounts after a first tap", () => {
    requestGymOpen("upper-a");
    const request = takePendingGymOpen();
    expect(request).toEqual({ routineId: "upper-a" });
    expect(takePendingGymOpen()).toBeNull();
    const listener = vi.fn();
    window.addEventListener(OPEN_GYM_EVENT, listener);
    requestGymOpen("lower-b");
    expect(listener).toHaveBeenCalledOnce();
    expect(takePendingGymOpen()).toEqual({ routineId: "lower-b" });
    window.removeEventListener(OPEN_GYM_EVENT, listener);
  });
  it("discards a first-open request if the user leaves Gym before its bundle is ready", () => {
    requestGymOpen("upper-a");
    window.dispatchEvent(new CustomEvent("lifeos:core-view-changed", { detail: "more" }));
    expect(takePendingGymOpen()).toBeNull();
    requestGymOpen("lower-b");
    window.dispatchEvent(new CustomEvent("lifeos:core-view-changed", { detail: "utd" }));
    expect(takePendingGymOpen()).toEqual({ routineId: "lower-b" });
  });
});
