/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { UtdCampusPanel } from "./utd-campus-panel";
import { fetchClientViewSnapshot } from "@/lib/integrations/utd/client-view-cache";

vi.mock("@/lib/integrations/utd/client-view-cache", () => ({
  CAMPUS_STATUS_CACHE: { key: "campus", url: "/campus", maxAgeMs: 300_000 },
  DINING_STATUS_CACHE: { key: "dining", url: "/dining", maxAgeMs: 300_000 },
  DHW_LOCATION_ID: "dhw",
  readClientViewSnapshot: () => null,
  fetchClientViewSnapshot: vi.fn(async () => ({ locations: [] })),
}));
vi.mock("@/components/utd-dining-panel", () => ({ DhwMenuPanel: () => null }));

let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.mocked(fetchClientViewSnapshot).mockClear();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  host = document.createElement("div");
  root = createRoot(host);
  await act(async () => { root.render(<UtdCampusPanel part="dining" />); });
  await act(async () => { vi.advanceTimersByTime(1); });
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("skips hidden-tab polling and refreshes through the cache on resume", async () => {
  expect(fetchClientViewSnapshot).toHaveBeenCalledTimes(1);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(600_000);
  });
  expect(fetchClientViewSnapshot).toHaveBeenCalledTimes(1);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(fetchClientViewSnapshot).toHaveBeenCalledTimes(2);
  expect(fetchClientViewSnapshot).toHaveBeenLastCalledWith("dining", "/dining", expect.objectContaining({ force: false }));
});

it("removes refresh listeners and timers after unmount", async () => {
  await act(async () => { root.render(null); });
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(600_000);
  });
  expect(fetchClientViewSnapshot).toHaveBeenCalledTimes(1);
});
