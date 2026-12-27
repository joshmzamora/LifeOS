/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import { OPEN_GYM_EVENT } from "./gym-open-request";
import { loadGymState, saveGymState, type GymState } from "@/lib/gym/gym-model";
import { useGymRuntime } from "./use-gym-runtime";

vi.mock("@/lib/gym/gym-model", () => ({
  announceGymSaved: vi.fn(),
  gymSnapshotIsCurrent: vi.fn(() => false),
  createWorkoutFromRoutine: vi.fn(),
  distanceMeters: vi.fn((coords: GeolocationCoordinates) => coords.latitude === 1 ? 0 : 1_000),
  loadGymState: vi.fn(),
  saveGymState: vi.fn(() => true),
  gymSaveMark: vi.fn(() => "first:1"),
}));
vi.mock("@/lib/gym/gym-native-preferences", () => ({ saveNativeGymPrefs: vi.fn() }));
vi.mock("@/lib/gym/gym-surface-helpers", () => ({
  previousRoutineLog: vi.fn(),
  millisecondsUntilWorkoutMinuteChange: vi.fn(() => 30_000),
}));

const state = {
  activeWorkout: null,
  location: { latitude: 0, longitude: 0, radiusMeters: 100, autoOpen: true },
} as GymState;
const prefs = { keepAwake: false, restAlerts: false };
const setState = vi.fn();
const setOpen = vi.fn();
const setView = vi.fn();

type LocationSuccess = PositionCallback;
let callbacks: LocationSuccess[];
let container: HTMLDivElement;
let root: Root;
let originalGeolocation: Geolocation | undefined;

function Harness({ enabled, value = state }: { enabled: boolean; value?: GymState }) {
  useGymRuntime({
    state: value,
    prefs,
    open: false,
    locationAutoOpenEnabled: enabled,
    setState,
    setOpen,
    setView,
    setEditingRoutineId: vi.fn(),
  });
  return null;
}

it("keeps unsaved sets on screen across a cloud refresh", async () => {
  vi.mocked(loadGymState).mockReturnValueOnce(state);
  await act(async () => root.render(<Harness enabled={false} />));
  vi.mocked(saveGymState).mockReturnValueOnce(false);
  await act(async () => root.render(<Harness enabled={false} value={{ ...state, unit: "kg" }} />));
  expect(saveGymState).toHaveBeenCalledOnce();
  await act(async () => {
    window.dispatchEvent(new CustomEvent(PERSONAL_STATE_APPLIED_EVENT, { detail: { namespace: "gym" } }));
  });
  expect(loadGymState).toHaveBeenCalledOnce();
  expect(setState).not.toHaveBeenCalled();
});

it("opens history without resaving a freshly loaded archive", async () => {
  const loaded = { ...state, routines: [] };
  vi.mocked(loadGymState).mockReturnValueOnce(state).mockReturnValueOnce(loaded);
  await act(async () => root.render(<Harness enabled={false} />));
  await act(async () => { window.dispatchEvent(new CustomEvent(OPEN_GYM_EVENT, { detail: { view: "history" } })); });
  expect(setState).toHaveBeenCalledWith(loaded);
  await act(async () => root.render(<Harness enabled={false} value={loaded} />));
  expect(saveGymState).not.toHaveBeenCalled();
});

async function startLocationCheck() {
  await act(async () => { vi.advanceTimersByTime(251); });
}

function position(latitude: number): GeolocationPosition {
  return { coords: { latitude, longitude: 0 } } as GeolocationPosition;
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(loadGymState).mockReturnValue(state);
  callbacks = [];
  originalGeolocation = navigator.geolocation;
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: (success: LocationSuccess) => { callbacks.push(success); } },
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: originalGeolocation });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function AwakeHarness({ workoutId = "workout", open = true, keepAwake = true }: {
  workoutId?: string; open?: boolean; keepAwake?: boolean;
}) {
  const runtime = useGymRuntime({
    // A fresh object mimics recording a set without changing the workout ID.
    state: { ...state, activeWorkout: { id: workoutId } } as GymState,
    prefs: { ...prefs, keepAwake }, open, locationAutoOpenEnabled: false,
    setState, setOpen, setView, setEditingRoutineId: vi.fn(),
  });
  return <button onClick={runtime.retryWake}>{runtime.wakeStatus}</button>;
}

describe("Gym wake lock ownership", () => {
  const sentinel = () => ({ released: false, release: vi.fn(async () => undefined) });
  let originalWakeLock: PropertyDescriptor | undefined;
  let request: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    originalWakeLock = Object.getOwnPropertyDescriptor(navigator, "wakeLock");
    request = vi.fn();
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  });

  afterEach(() => {
    if (originalWakeLock) Object.defineProperty(navigator, "wakeLock", originalWakeLock);
    else Reflect.deleteProperty(navigator, "wakeLock");
  });

  it("keeps one lock across set edits and releases it when the workout closes", async () => {
    const lock = sentinel();
    request.mockResolvedValue(lock);
    await act(async () => { root.render(<AwakeHarness />); });
    await act(async () => { root.render(<AwakeHarness />); });
    expect(request).toHaveBeenCalledTimes(1);
    expect(lock.release).not.toHaveBeenCalled();
    await act(async () => { root.render(<AwakeHarness open={false} />); });
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it("deduplicates pending requests and releases a late result after closing", async () => {
    const lock = sentinel();
    let resolve!: (value: typeof lock) => void;
    request.mockReturnValue(new Promise(done => { resolve = done; }));
    await act(async () => { root.render(<AwakeHarness />); });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { root.render(<AwakeHarness open={false} />); });
    await act(async () => { resolve(lock); });
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it("does not let an obsolete request replace a new workout's lock", async () => {
    const oldLock = sentinel();
    const newLock = sentinel();
    let resolve!: (value: typeof oldLock) => void;
    request.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValueOnce(newLock);
    await act(async () => { root.render(<AwakeHarness />); });
    await act(async () => { root.render(<AwakeHarness workoutId="new" />); });
    await act(async () => { resolve(oldLock); });
    expect(oldLock.release).toHaveBeenCalledTimes(1);
    expect(newLock.release).not.toHaveBeenCalled();
    await act(async () => { root.render(<AwakeHarness workoutId="new" keepAwake={false} />); });
    expect(newLock.release).toHaveBeenCalledTimes(1);
  });

  it("releases a pending lock when hidden and reacquires on return", async () => {
    const lock = sentinel();
    let resolve!: (value: typeof lock) => void;
    request.mockReturnValueOnce(new Promise(done => { resolve = done; })).mockResolvedValueOnce(sentinel());
    await act(async () => { root.render(<AwakeHarness />); });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); resolve(lock); });
    expect(lock.release).toHaveBeenCalledTimes(1);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("reports system release, retries on request and resumes after page restoration", async () => {
    const lock = Object.assign(new EventTarget(), sentinel());
    const second = sentinel();
    request.mockResolvedValueOnce(lock).mockResolvedValueOnce(second).mockResolvedValueOnce(sentinel());
    await act(async () => { root.render(<AwakeHarness />); });
    expect(container.textContent).toBe("Active");
    await act(async () => { lock.dispatchEvent(new Event("release")); });
    expect(container.textContent).toBe("Paused");
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { container.querySelector("button")!.click(); });
    expect(container.textContent).toBe("Active");
    await act(async () => { window.dispatchEvent(new Event("pagehide")); });
    expect(second.release).toHaveBeenCalledOnce();
    await act(async () => { window.dispatchEvent(new Event("pageshow")); });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("tolerates unsupported and rejected wake locks", async () => {
    request.mockRejectedValue(new Error("not allowed"));
    await act(async () => { root.render(<AwakeHarness />); });
    await act(async () => { root.render(<AwakeHarness open={false} />); });
    Reflect.deleteProperty(navigator, "wakeLock");
    await act(async () => { root.render(<AwakeHarness />); });
    expect(container.textContent).toBe("Unavailable");
    expect(request).toHaveBeenCalledTimes(1);
  });
});

describe("Gym location auto-open", () => {
  it("ignores a pending location result after auto-open is disabled", async () => {
    await act(async () => { root.render(<Harness enabled />); });
    await startLocationCheck();
    expect(callbacks).toHaveLength(1);

    await act(async () => { root.render(<Harness enabled={false} />); });
    await act(async () => { callbacks[0](position(1)); });

    expect(setOpen).not.toHaveBeenCalled();
    expect(setView).not.toHaveBeenCalled();
  });

  it("ignores an older request that resolves after a newer location check", async () => {
    await act(async () => { root.render(<Harness enabled />); });
    await startLocationCheck();
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(callbacks).toHaveLength(2);

    await act(async () => { callbacks[1](position(0)); });
    await act(async () => { callbacks[0](position(1)); });

    expect(setOpen).not.toHaveBeenCalled();
    expect(setView).not.toHaveBeenCalled();
  });

  it("still opens Gym when the current location result is nearby", async () => {
    await act(async () => { root.render(<Harness enabled />); });
    await startLocationCheck();
    await act(async () => { callbacks[0](position(1)); });

    expect(setOpen).toHaveBeenCalledWith(true);
    expect(setView).toHaveBeenCalledWith("workout");
  });
});
