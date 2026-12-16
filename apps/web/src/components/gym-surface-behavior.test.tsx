// @vitest-environment jsdom
import { Activity, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultGymStateForProfile, loadGymState, saveGymState, type ActiveGymWorkout, type GymSet, type GymState, type GymWorkoutLog } from "@/lib/gym/gym-model";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";

const sync = vi.hoisted(() => ({
  gymPendingSync: vi.fn(async () => false),
  resolveGymSyncConflict: vi.fn(),
  queuePersonalStateSync: vi.fn(async () => undefined),
}));
vi.mock("@/lib/storage/personal-state-client", () => sync);
vi.mock("@/lib/suite/post-xp", () => ({ postSuiteXpEvent: vi.fn(async () => true), postGymXp: vi.fn(() => null) }));

import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { PreferencesProvider } from "@/lib/preferences/use-lifeos-preferences";
import { GymSurface } from "./gym-surface";

const set = (id: string, patch: Partial<GymSet> = {}): GymSet =>
  ({ id, weight: 135, reps: 5, rpe: null, completed: false, type: "working", ...patch });
const bench = (sets: GymSet[], id = "bench") => ({ id, exerciseId: "bench-press", name: "Bench Press", notes: "", sets });
const active = (sets: GymSet[], patch: Partial<ActiveGymWorkout> = {}): ActiveGymWorkout => ({
  id: "w1", name: "Push", startedAt: new Date().toISOString(), notes: "", restSeconds: 90, exercises: [bench(sets)], ...patch,
});
const log = (id: string, exercises: GymWorkoutLog["exercises"], endedAt: string): GymWorkoutLog =>
  ({ id, name: `Past ${id}`, startedAt: endedAt, endedAt, notes: "", restSeconds: 90, exercises });
const gymState = (patch: Partial<GymState> = {}): GymState => ({ ...defaultGymStateForProfile("josh"), ...patch });

let host: HTMLDivElement;
let root: Root;

const button = (name: string | RegExp) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find((node) => {
    const text = node.getAttribute("aria-label") ?? node.textContent ?? "";
    return typeof name === "string" ? text === name : name.test(text);
  });
  if (!found) throw new Error(`Missing button ${name}`);
  return found;
};
const input = (label: string) => {
  const found = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`);
  if (!found) throw new Error(`Missing input ${label}`);
  return found;
};
const type = (field: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const pointer = (node: Element, kind: string) => act(() => { node.dispatchEvent(new Event(kind, { bubbles: true, cancelable: true })); });
const mount = (mode: "visible" | "hidden" = "visible") =>
  act(async () => { root.render(<PreferencesProvider value={{ ...DEFAULT_PREFERENCES, gymLayout: "detailed" }}>
    <Activity mode={mode}><GymSurface locationAutoOpenEnabled={false} /></Activity>
  </PreferencesProvider>); });
const openGym = () => act(async () => { requestGymOpen(); });
/** What the workspace sync does after it accepts a newer snapshot from another device. */
const applyRemote = (state: GymState) => act(async () => {
  saveGymState(state);
  window.dispatchEvent(new CustomEvent(PERSONAL_STATE_APPLIED_EVENT, { detail: { namespace: "gym" } }));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("typing and stepping a weight", () => {
  it("shows stepper changes while the weight field keeps focus", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    const weight = input("Bench Press set 1 weight");
    act(() => weight.focus());
    const plus = button("Increase Bench Press set 1 weight by 5");
    // A touch on the stepper never blurs the field, so its draft stays open.
    pointer(plus, "pointerdown");
    pointer(plus, "pointerup");
    expect(document.activeElement).toBe(weight);
    expect(weight.value).toBe("140");
    type(weight, "142.");
    expect(weight.value).toBe("142.");
    type(weight, "142.5");
    expect(loadGymState().activeWorkout!.exercises[0].sets[0].weight).toBe(142.5);
  });

  it("keeps partial cardio minutes on screen while typing", async () => {
    const run = { ...bench([set("s1", { weight: null, reps: null })]), exerciseId: "treadmill", name: "Treadmill" };
    saveGymState(gymState({ activeWorkout: active([], { exercises: [run] }) }));
    await mount();
    await openGym();
    const minutes = input("Treadmill interval 1 duration in minutes");
    act(() => minutes.focus());
    for (const text of ["0", "0.", "0.5", "1.23456"]) {
      type(minutes, text);
      expect(minutes.value).toBe(text);
    }
  });
});

describe("the workout clock", () => {
  it("shows the real duration as soon as a closed workout is reopened", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-11-02T15:00:00.000Z"));
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    expect(host.textContent).toContain("Active · 0 min");
    act(() => button("Close Gym").click());
    vi.setSystemTime(new Date("2026-11-02T15:20:00.000Z"));
    await openGym();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(host.textContent).toContain("Active · 20 min");
  });
});

describe("returning to a retained Gym screen", () => {
  it("adopts a workout synced while another tab was on screen instead of overwriting it", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    await mount("hidden");
    const other = log("phone", [bench([set("p1", { completed: true })])], "2026-11-01T15:00:00.000Z");
    await applyRemote(gymState({ activeWorkout: active([set("s1")]), history: [other] }));
    await mount();
    type(input("Bench Press set 1 reps"), "6");
    const saved = loadGymState();
    expect(saved.activeWorkout!.exercises[0].sets[0].reps).toBe(6);
    expect(saved.history.map((entry) => entry.id)).toEqual(["phone"]);
  });

  it("adopts a workout finished in another browser tab", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    const done = log("w1", [bench([set("s1", { completed: true })])], "2026-11-02T16:00:00.000Z");
    await act(async () => {
      saveGymState(gymState({ history: [done] }));
      const key = [...Array(localStorage.length).keys()].map((index) => localStorage.key(index)!).find((name) => name.endsWith("lifeos.gym.v1"))!;
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    act(() => button("PPL").click());
    expect(loadGymState().history.map((entry) => entry.id)).toEqual(["w1"]);
    expect(loadGymState().activeWorkout).toBeNull();
  });
});

describe("the seven-day rhythm", () => {
  it("moves to the new day when Gym stays open past midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date(2026, 10, 10, 22, 0));
    saveGymState(gymState({ history: [log("old", [bench([set("s", { completed: true })])], new Date(2026, 10, 4, 10, 0).toISOString())] }));
    await mount();
    await openGym();
    expect(host.querySelector(".gym-home-week-copy")!.textContent).toContain("1 of 7");
    vi.setSystemTime(new Date(2026, 10, 11, 8, 0));
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(host.querySelector(".gym-home-week-copy")!.textContent).toContain("0 of 7");
    act(() => button("Progress").click());
    expect(host.textContent).toContain("17 days");
    vi.setSystemTime(new Date(2026, 10, 12, 8, 0));
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(host.textContent).toContain("07 days");
  });
});

describe("PR detection", () => {
  it("compares against every entry of an exercise done twice in one workout", async () => {
    const past = log("past", [
      bench([set("a", { weight: 135, completed: true })], "first"),
      bench([set("b", { weight: 225, completed: true })], "second"),
    ], "2026-11-01T15:00:00.000Z");
    saveGymState(gymState({ activeWorkout: active([set("s1", { weight: 185 }), set("s2", { weight: 230 })]), history: [past] }));
    await mount();
    await openGym();
    act(() => button("Bench Press, set 1: complete set").click());
    expect(host.textContent).not.toContain("New PR");
    act(() => button("Bench Press, set 2: complete set").click());
    expect(host.textContent).toContain("Weight PR · 230 lb × 5");
  });
});

describe("merging a sync conflict", () => {
  const remoteLog = log("phone", [bench([set("p1", { completed: true })])], "2026-11-01T15:00:00.000Z");
  const conflict = () => act(async () => {
    sync.gymPendingSync.mockResolvedValue(true);
    window.dispatchEvent(new Event("lifeos:gym-sync-conflict"));
  });

  it("queues the newest edits before merging so the last set is not dropped", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    let queued: GymState | null = null;
    sync.queuePersonalStateSync.mockImplementation((async (_name: string, payload: GymState) => { queued = payload; }) as never);
    sync.resolveGymSyncConflict.mockImplementation(async () => ({
      applied: true, state: { ...(queued ?? gymState({ activeWorkout: active([set("s1")]) })), history: [remoteLog] },
    }));
    await conflict();
    act(() => button("Bench Press, set 1: complete set").click());
    await act(async () => { button("Merge histories").click(); });
    const saved = loadGymState();
    expect(saved.history.map((entry) => entry.id)).toEqual(["phone"]);
    expect(saved.activeWorkout!.exercises[0].sets[0].completed).toBe(true);
  });

  it("keeps both the merged history and a set logged while the merge was running", async () => {
    const before = gymState({ activeWorkout: active([set("s1"), set("s2")]) });
    saveGymState(before);
    await mount();
    await openGym();
    let finish!: (result: { applied: boolean; state: GymState }) => void;
    sync.resolveGymSyncConflict.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    await conflict();
    await act(async () => { button("Merge histories").click(); });
    act(() => button("Bench Press, set 1: complete set").click());
    await act(async () => { finish({ applied: true, state: { ...before, history: [remoteLog] } }); });
    const saved = loadGymState();
    expect(saved.history.map((entry) => entry.id)).toEqual(["phone"]);
    expect(saved.activeWorkout!.exercises[0].sets[0].completed).toBe(true);
    expect(saved.recoveredActiveWorkouts ?? []).toEqual([]);
  });
});

describe("a device that cannot store Gym changes", () => {
  it("keeps the logged set when Gym is closed and resumed", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    try {
      act(() => button("Bench Press, set 1: complete set").click());
      expect(host.textContent).toContain("Gym changes are not saved on this device");
      act(() => button("Close Gym").click());
      await openGym();
      expect(host.textContent).toContain("1 / 1 sets");
    } finally { full.mockRestore(); }
  });
});
