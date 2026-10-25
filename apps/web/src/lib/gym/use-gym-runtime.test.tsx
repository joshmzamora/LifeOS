/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GymState } from "@/lib/gym/gym-model";
import { useGymRuntime } from "./use-gym-runtime";

vi.mock("@/lib/gym/gym-model", () => ({
  createWorkoutFromRoutine: vi.fn(),
  distanceMeters: vi.fn((coords: GeolocationCoordinates) => coords.latitude === 1 ? 0 : 1_000),
  loadGymState: vi.fn(),
  saveGymState: vi.fn(() => true),
}));
vi.mock("@/lib/gym/gym-native-preferences", () => ({ saveNativeGymPrefs: vi.fn() }));
vi.mock("@/lib/gym/gym-surface-helpers", () => ({ previousRoutineLog: vi.fn() }));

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

function Harness({ enabled }: { enabled: boolean }) {
  useGymRuntime({
    state,
    prefs,
    open: false,
    locationAutoOpenEnabled: enabled,
    setState,
    setOpen,
    setView,
  });
  return null;
}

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
