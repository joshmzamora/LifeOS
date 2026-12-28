// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { requestGymOpen, takePendingGymOpen, hasPendingGymOpen } from "@/lib/gym/gym-open-request";
import { viewLoaders } from "@/lib/navigation/view-preload";
import { EmbeddedGymSurface } from "./embedded-gym-surface";

const consume = vi.fn();
function FakeLogger() {
  useEffect(() => { consume(takePendingGymOpen()); }, []);
  return <div>Workout log</div>;
}
const logger = { GymSurface: FakeLogger } as Awaited<ReturnType<typeof viewLoaders.GymSurface>>;
function pendingChunk() {
  let resolve!: (value: typeof logger) => void;
  const promise = new Promise<typeof logger>(done => { resolve = done; });
  return { promise, resolve };
}

const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
async function showPlan() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(host);
  await act(async () => root.render(<EmbeddedGymSurface />));
}
afterEach(async () => {
  await act(async () => root.unmount());
  takePendingGymOpen();
  consume.mockClear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the log out of the plan and handles the latest tap once", async () => {
  const chunk = pendingChunk();
  const load = vi.spyOn(viewLoaders, "GymSurface").mockReturnValue(chunk.promise);
  await showPlan();
  expect(load).not.toHaveBeenCalled();
  await act(async () => { requestGymOpen("upper-a"); requestGymOpen("lower-b"); });
  expect(load).toHaveBeenCalledOnce();
  await act(async () => chunk.resolve(logger));
  expect(consume).toHaveBeenCalledExactlyOnceWith({ routineId: "lower-b" });
});

it("retries an offline shortcut without replaying the failed request", async () => {
  vi.spyOn(viewLoaders, "GymSurface").mockRejectedValueOnce(new Error("offline")).mockResolvedValue(logger);
  requestGymOpen("upper-a");
  await showPlan();
  expect(host.textContent).toContain("retry");
  expect(hasPendingGymOpen()).toBe(false);
  await act(async () => requestGymOpen({ view: "history" }));
  expect(consume).toHaveBeenCalledExactlyOnceWith({ view: "history" });
});

it("ignores a late load after leaving Gym", async () => {
  const chunk = pendingChunk();
  vi.spyOn(viewLoaders, "GymSurface").mockReturnValue(chunk.promise);
  await showPlan();
  await act(async () => requestGymOpen("upper-a"));
  window.dispatchEvent(new CustomEvent("lifeos:core-view-changed", { detail: "home" }));
  await act(async () => root.render(null));
  await act(async () => chunk.resolve(logger));
  await act(async () => root.render(<EmbeddedGymSurface />));
  expect(consume).not.toHaveBeenCalled();
});
