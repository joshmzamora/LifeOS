/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { viewLoaders } from "@/lib/navigation/view-preload";
import { UtdCampusPanel } from "./utd-campus-panel";
import { fetchClientViewSnapshot } from "@/lib/integrations/utd/client-view-cache";
import type { CampusStatusResponse, DiningResponse } from "./utd-campus-types";

vi.mock("@/lib/integrations/utd/client-view-cache", () => ({
  CAMPUS_STATUS_CACHE: { key: "campus", url: "/campus", maxAgeMs: 300_000 },
  DINING_STATUS_CACHE: { key: "dining", url: "/dining", maxAgeMs: 300_000 },
  DHW_LOCATION_ID: "dhw",
  readClientViewSnapshot: () => null,
  fetchClientViewSnapshot: vi.fn(),
}));
vi.mock("@/components/utd-dining-panel", async () => {
  const { createElement } = await import("react");
  return {
    DhwMenuPanel: ({ location, loadingLocations }: { location: { venue: string }; loadingLocations: boolean }) =>
      createElement("output", { "data-testid": "dining-status" }, `${location.venue}|${loadingLocations ? "loading" : "ready"}`),
  };
});
vi.mock("next/dynamic", async () => {
  const { createElement } = await import("react");
  return {
    default: (loader: () => unknown) => String(loader).includes("UtdHoursPanel")
      ? ({ campus, dining, loading }: { campus: CampusStatusResponse | null; dining: DiningResponse | null; loading: boolean }) =>
        createElement("output", { "data-testid": "hours-status" },
          `${campus?.recreation[0]?.name ?? "no campus"}|${dining?.locations[0]?.venue ?? "no dining"}|${loading ? "loading" : "ready"}`)
      : () => null,
  };
});

function campusResponse(name: string): CampusStatusResponse {
  return { recreation: [{ name }], library: null, fetchedAt: "", sources: {} } as CampusStatusResponse;
}

function diningResponse(venue: string): DiningResponse {
  return {
    locations: [{ area: "Dining Hall West", venue, hours: "", closingSoon: false, boost: false, deliveryRobot: false, sourceIds: ["dine-on-campus"] }],
    openNow: [], schedule: [], unavailable: false, message: null, fetchedAt: "", sourceUrl: "",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const fetchMock = vi.mocked(fetchClientViewSnapshot);
let host: HTMLDivElement;
let root: Root;

async function mount(part: "dining" | "gym" | "hours") {
  await act(async () => { root.render(<UtdCampusPanel part={part} />); });
  await act(async () => { vi.advanceTimersByTime(1); });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (key) => (key === "campus" ? campusResponse("Initial campus") : diningResponse("Initial dining")) as never);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("retries a missing Dining module and reuses the status already loaded", async () => {
  fetchMock.mockImplementationOnce(async () => diningResponse("Dining Hall West updated"));
  const load = vi.spyOn(viewLoaders, "DhwMenuPanel").mockRejectedValueOnce(new Error("offline"));
  await mount("dining");
  expect(host.textContent).toContain("Couldn’t open Dining");
  await act(async () => host.querySelector<HTMLButtonElement>(".lifeos-retry button")!.click());
  expect(load).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("Dining Hall West updated|ready");
  expect(fetchMock).toHaveBeenCalledOnce();
});

it("skips hidden-tab polling and refreshes through the cache on resume", async () => {
  await mount("dining");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(600_000);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock).toHaveBeenLastCalledWith("dining", "/dining", expect.objectContaining({ force: false }));
});

it("removes refresh listeners and timers after unmount", async () => {
  await mount("dining");
  await act(async () => { root.render(null); });
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(600_000);
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("coalesces simultaneous focus and visibility refreshes", async () => {
  const pending = deferred<DiningResponse>();
  fetchMock.mockImplementationOnce(async () => diningResponse("Initial dining"))
    .mockImplementationOnce(() => pending.promise as never);
  await mount("dining");
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await act(async () => { pending.resolve(diningResponse("Dining Hall West updated")); });
  expect(host.textContent).toContain("Dining Hall West updated|ready");
});

it("does not let a quiet cached response supersede an initial pending load", async () => {
  const pending = deferred<DiningResponse>();
  fetchMock.mockImplementationOnce(() => pending.promise as never)
    .mockImplementationOnce(async () => diningResponse("Dining Hall West stale"));
  await mount("dining");
  expect(host.textContent).toContain("Dining Hall West|loading");
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("Dining Hall West|loading");
  await act(async () => { pending.resolve(diningResponse("Dining Hall West newest")); });
  expect(host.textContent).toContain("Dining Hall West newest|ready");
});

it("forces a retry and does not let a quiet cache hit replace its pending result", async () => {
  fetchMock.mockImplementation((key) => key === "campus"
    ? Promise.reject(new Error("campus offline")) as never
    : Promise.resolve(diningResponse("Cached dining")) as never);
  await mount("hours");
  expect(host.textContent).toContain("Some campus hours couldn’t load.");

  const pendingCampus = deferred<CampusStatusResponse>();
  const pendingDining = deferred<DiningResponse>();
  fetchMock.mockImplementation((key) => key === "campus" ? pendingCampus.promise as never : pendingDining.promise as never);
  await act(async () => {
    host.querySelector(".utd-campus-alert button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  expect(fetchMock).toHaveBeenLastCalledWith("dining", "/dining", expect.objectContaining({ force: true }));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(fetchMock).toHaveBeenCalledTimes(4);
  await act(async () => {
    pendingCampus.resolve(campusResponse("Fresh campus"));
    pendingDining.resolve(diningResponse("Fresh dining"));
  });
  expect(host.textContent).toContain("Fresh campus|Fresh dining|ready");
  expect(host.textContent).not.toContain("Live UTD data is unavailable.");
});

it("reports a partial Hours failure while retaining successful and previously loaded feeds", async () => {
  await mount("hours");
  expect(host.textContent).toContain("Initial campus|Initial dining|ready");
  fetchMock.mockImplementation((key) => key === "campus"
    ? Promise.reject(new Error("campus offline")) as never
    : Promise.resolve(diningResponse("Updated dining")) as never);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(host.textContent).toContain("Some campus hours couldn’t load.");
  expect(host.textContent).toContain("Initial campus|Updated dining|ready");
});

it("keeps an existing Hours warning through failed quiet refreshes and clears it after recovery", async () => {
  fetchMock.mockImplementation((key) => key === "campus"
    ? Promise.reject(new Error("campus offline")) as never
    : Promise.resolve(diningResponse("Initial dining")) as never);
  await mount("hours");
  expect(host.textContent).toContain("Some campus hours couldn’t load.");
  fetchMock.mockImplementation(() => Promise.reject(new Error("offline")) as never);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(host.textContent).toContain("Campus hours couldn’t load.");
  fetchMock.mockImplementation(async (key) => (key === "campus" ? campusResponse("Recovered campus") : diningResponse("Recovered dining")) as never);
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(host.textContent).not.toContain("Live UTD data is unavailable.");
  expect(host.textContent).toContain("Recovered campus|Recovered dining|ready");
});

it("ignores responses from the previous section after switching to Dining", async () => {
  const oldCampus = deferred<CampusStatusResponse>();
  fetchMock.mockImplementation((key) => key === "campus" ? oldCampus.promise as never : Promise.resolve(diningResponse("Dining Hall West switched")) as never);
  await mount("gym");
  await act(async () => { root.render(<UtdCampusPanel part="dining" />); });
  await act(async () => { vi.advanceTimersByTime(1); });
  await act(async () => { oldCampus.resolve(campusResponse("Late gym")); });
  expect(host.textContent).toContain("Dining Hall West switched|ready");
  expect(host.textContent).not.toContain("Late gym");
});

it("does not carry a failed Hours feed warning into the independent Dining menu", async () => {
  fetchMock.mockImplementation((key) => key === "campus"
    ? Promise.reject(new Error("campus offline")) as never
    : Promise.resolve(diningResponse("Dining Hall West available")) as never);
  await mount("hours");
  expect(host.textContent).toContain("Some campus hours couldn’t load.");
  await act(async () => { root.render(<UtdCampusPanel part="dining" />); });
  expect(host.textContent).not.toContain("Live UTD data is unavailable.");
  await act(async () => { vi.advanceTimersByTime(1); });
  expect(host.textContent).toContain("Dining Hall West available|ready");
  expect(host.textContent).not.toContain("Some campus hours couldn’t load.");
});

it("retries visible Hours on reconnect without waiting for focus", async () => {
  fetchMock.mockRejectedValueOnce(new Error("offline"));
  await mount("hours");
  expect(host.textContent).toContain("Some campus hours couldn’t load.");
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(fetchMock).toHaveBeenCalledTimes(4);
  expect(host.textContent).not.toContain("Live UTD data is unavailable.");
});
