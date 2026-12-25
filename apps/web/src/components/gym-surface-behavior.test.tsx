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
vi.mock("@/lib/hooks/use-shared-suite", () => ({ useSuite: () => ({ snapshot: { xpEvents: [], instances: [], revision: 0, epochMonday: "" }, now: new Date() }) }));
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
const pointer = (node: Element, kind: string) => act(() => { node.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, button: 0 })); });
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
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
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
  sync.gymPendingSync.mockResolvedValue(false);
});

const logged = () => loadGymState().activeWorkout!.exercises[0].sets.map(({ completed }) => completed);
const pause = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 520)); });

describe("typing and stepping a weight", () => {
  it("shows stepper changes while the weight field keeps focus", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    const weight = input("Bench Press weight");
    act(() => weight.focus());
    pointer(button("More weight"), "pointerdown");
    pointer(button("More weight"), "pointerup");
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
    const minutes = input("Treadmill minutes");
    act(() => minutes.focus());
    for (const text of ["0", "0.", "0.5", "1.23456"]) {
      type(minutes, text);
      expect(minutes.value).toBe(text);
    }
  });

  it("keeps a finished interval finished while typing 0.5, but not when it is left at 0", async () => {
    const run = { ...bench([set("s1", { weight: null, reps: null, completed: true, cardio: { durationSeconds: 600, distanceKm: 1 } }), set("s2", { weight: null, reps: null })]), exerciseId: "treadmill", name: "Treadmill" };
    saveGymState(gymState({ activeWorkout: active([], { exercises: [run] }) }));
    await mount();
    await openGym();
    act(() => button(/^Set 1/).click());
    const minutes = input("Treadmill minutes");
    const first = () => loadGymState().activeWorkout!.exercises[0].sets[0];
    act(() => minutes.focus());
    for (const text of ["0", "0.", "0.5"]) {
      type(minutes, text);
      expect(first().completed).toBe(true);
    }
    act(() => minutes.blur());
    expect(first()).toMatchObject({ completed: true, cardio: { durationSeconds: 30, distanceKm: 1 } });
    act(() => minutes.focus());
    type(minutes, "0");
    act(() => minutes.blur());
    expect(first().completed).toBe(false);
  });
});

describe("changing the workout from its sheets", () => {
  it("removes a set and brings it back, and starts an empty workout with a question", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1"), set("s2")]) }));
    await mount();
    await openGym();
    act(() => button("More").click());
    act(() => button("Warm-up").click());
    expect(loadGymState().activeWorkout!.exercises[0].sets[0].type).toBe("warmup");
    act(() => button("Remove this set").click());
    expect(logged()).toHaveLength(1);
    act(() => button("Undo").click());
    expect(loadGymState().activeWorkout!.exercises[0].sets.map(({ id }) => id)).toEqual(["s1", "s2"]);

    // Logging on makes the offer go away.
    act(() => button("More").click());
    act(() => button("Remove this set").click());
    act(() => button("Log set 1").click());
    expect([...host.querySelectorAll("button")].some((node) => node.textContent === "Undo")).toBe(false);

    act(() => button("More").click());
    act(() => button("Remove exercise").click());
    expect(host.textContent).toContain("What are you starting with?");
    expect(button("Add an exercise")).toBeTruthy();
  });
});

describe("undoing a removal", () => {
  const offered = () => [...host.querySelectorAll("button")].some((node) => node.textContent === "Undo");
  const pair = () => active([], { exercises: [
    { ...bench([set("a1", { completed: true })], "a"), supersetGroup: "g" },
    { ...bench([set("b1", { completed: true, weight: 100 }), set("b2")], "b"), name: "Row", supersetGroup: "g" },
    bench([set("c1")], "c"),
  ] });
  const removeRow = () => { act(() => button("More").click()); act(() => button("Remove exercise").click()); };

  it("puts an exercise back with its sets, place and superset", async () => {
    const before = pair();
    saveGymState(gymState({ activeWorkout: before }));
    await mount();
    await openGym();
    removeRow();
    expect(loadGymState().activeWorkout!.exercises.map(({ id, supersetGroup }) => [id, supersetGroup])).toEqual([["a", undefined], ["c", undefined]]);
    expect(host.textContent).toContain("Row removed.");
    // Logging on does not take the offer away.
    act(() => button("Log set 1").click());
    expect(offered()).toBe(true);
    act(() => button("Undo").click());
    const { exercises } = loadGymState().activeWorkout!;
    expect(exercises.slice(0, 2)).toEqual(before.exercises.slice(0, 2));
    expect(exercises[2].sets[0].completed).toBe(true);
    expect(host.querySelector(".focus-title h2")!.textContent).toBe("Row");
    expect(offered()).toBe(false);
  });

  it("converts what comes back when the unit changed, and works from an emptied workout", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1", { completed: true, weight: 100 })]) }));
    await mount();
    await openGym();
    removeRow();
    expect(host.textContent).toContain("What are you starting with?");
    await applyRemote({ ...loadGymState(), unit: "kg" });
    act(() => button("Undo").click());
    expect(loadGymState().activeWorkout!.exercises[0].sets[0]).toMatchObject({ weight: 45.4, completed: true });
  });

  it("is offered over an old warning and a waiting merge", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1", { completed: true }), set("s2", { reps: null })]) }));
    sync.gymPendingSync.mockResolvedValue(true);
    await mount();
    await openGym();
    act(() => button("Log set 2").click());
    expect(host.textContent).toContain("Enter reps before completing this set.");
    act(() => button("More").click());
    act(() => button("Remove this set").click());
    expect(host.textContent).not.toContain("Enter reps");
    act(() => button("Undo").click());
    expect(logged()).toEqual([true, false]);
    expect(button("Merge")).toBeTruthy();
  });
});

describe("the screen after something is taken out", () => {
  const three = () => active([], { exercises: ["a", "b", "c"].map((id, index) => ({ ...bench([set(`${id}1`, { completed: index === 0 })], id), name: `Lift ${id}` })) });
  const title = () => host.querySelector(".focus-title h2")?.textContent;

  it("shows the exercise that took a removed one's place, never one that is done", async () => {
    saveGymState(gymState({ activeWorkout: three() }));
    await mount();
    await openGym();
    expect(title()).toBe("Lift b");
    act(() => button("More").click());
    act(() => button("Remove exercise").click());
    expect(title()).toBe("Lift c");
    expect(button("Log set 1")).toBeTruthy();
    // Another device replaces the workout.
    await applyRemote(gymState({ activeWorkout: active([set("n1", { completed: true }), set("n2")], { id: "w2" }) }));
    expect(button("Log set 2")).toBeTruthy();
  });

  it("moves on when the last open set is left out", async () => {
    saveGymState(gymState({ activeWorkout: active([], { exercises: [{ ...bench([set("a1", { completed: true }), set("a2")], "a"), name: "Lift a" }, { ...bench([set("b1")], "b"), name: "Lift b" }] }) }));
    await mount();
    await openGym();
    act(() => button("More").click());
    act(() => button("Remove this set").click());
    await pause();
    expect(title()).toBe("Lift b");
  });

  it("carries a weight from the plate calculator to the later sets that had the same one", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1"), set("s2"), set("s3", { weight: 95 })]) }));
    await mount();
    await openGym();
    act(() => button("More").click());
    act(() => button("Plate calculator").click());
    type([...document.querySelectorAll("label")].find((label) => label.textContent === "Total")!.querySelector("input")!, "185");
    act(() => button("Use 185 lb").click());
    expect(loadGymState().activeWorkout!.exercises[0].sets.map(({ weight }) => weight)).toEqual([185, 185, 95]);
  });
});

describe("the workout clock", () => {
  it("shows the real duration as soon as a closed workout is reopened", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-11-02T15:00:00.000Z"));
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    expect(host.textContent).toContain("0 min");
    act(() => button("Close Gym").click());
    vi.setSystemTime(new Date("2026-11-02T15:20:00.000Z"));
    await openGym();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(host.textContent).toContain("20 min");
  });
});

it("opens the log and its history with a damaged entry among the good ones", async () => {
  saveGymState(gymState({ history: [null, { id: "half", name: "Half", startedAt: "2026-11-02T15:00:00.000Z" }, log("good", [bench([set("s", { completed: true })])], "2026-11-01T15:00:00.000Z")] as never }));
  await mount();
  await act(async () => { requestGymOpen({ view: "history" }); });
  expect(input("Search workout history").placeholder).toBe("Search 2 workouts");
  expect(button("Export backup")).toBeTruthy();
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
    type(input("Bench Press reps"), "6");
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
    expect(host.textContent).toContain("1workout in 7 days");
    vi.setSystemTime(new Date(2026, 10, 12, 8, 0));
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(host.textContent).toContain("0workouts in 7 days");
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
    act(() => button("Log set 1").click());
    expect(host.textContent).not.toContain("New record");
    await pause();
    act(() => button("Log set 2").click());
    expect(host.textContent).toMatch(/New record:? ?230 lb × 5/);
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
    act(() => button("Log set 1").click());
    await act(async () => { button("Merge").click(); });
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
    await act(async () => { button("Merge").click(); });
    act(() => button("Log set 1").click());
    await act(async () => { finish({ applied: true, state: { ...before, history: [remoteLog] } }); });
    const saved = loadGymState();
    expect(saved.history.map((entry) => entry.id)).toEqual(["phone"]);
    expect(saved.activeWorkout!.exercises[0].sets[0].completed).toBe(true);
    expect(saved.recoveredActiveWorkouts ?? []).toEqual([]);
  });
});

describe("a copy kept by a merge", () => {
  const kept = active([set("s1", { completed: true, weight: 95 })], { id: "kept", name: "Push (device recovery)" });

  it("is pointed out in the workout", async () => {
    const before = gymState({ activeWorkout: active([set("s1", { completed: true })]) });
    saveGymState(before);
    await mount();
    await openGym();
    sync.resolveGymSyncConflict.mockResolvedValue({ applied: true, state: { ...before, recoveredActiveWorkouts: [kept] } });
    sync.gymPendingSync.mockResolvedValue(true);
    await act(async () => { window.dispatchEvent(new Event("lifeos:gym-sync-conflict")); });
    await act(async () => { button("Merge").click(); });
    expect(host.textContent).toContain("An unfinished copy with different sets is kept in the workout log.");
    act(() => button("OK").click());
    expect(host.textContent).not.toContain("An unfinished copy");
  });

  it("adds only its own sets to Past workouts, and Undo brings all of them back", async () => {
    const past = log("w1", [bench([set("s1", { completed: true })])], "2026-11-01T15:00:00.000Z");
    const draft = active([set("s1", { completed: true }), set("s2", { completed: true })], { id: "recovered-active-w1-abc" });
    saveGymState(gymState({ activeWorkout: draft, history: [past] }));
    await mount();
    await openGym();
    act(() => button("Finish workout").click());
    expect(loadGymState().history.map((entry) => entry.exercises[0].sets.map(({ id }) => id))).toEqual([["s2"], ["s1"]]);
    await pause();
    await pause();
    act(() => button(/^Undo finish/).click());
    expect(logged()).toEqual([true, true]);
    await applyRemote(gymState({ activeWorkout: { ...draft, exercises: [bench([set("s1", { completed: true })])] }, history: [past] }));
    await pause();
    act(() => button("Finish workout").click());
    expect(host.textContent).toContain("These sets are already in Past workouts.");
    expect(loadGymState().history).toHaveLength(1);
  });

  it("opens from outside the workout log, but never over the current workout", async () => {
    saveGymState(gymState({ recoveredActiveWorkouts: [kept] }));
    await mount();
    await act(async () => { requestGymOpen({ draftId: "kept" }); });
    expect(loadGymState()).toMatchObject({ activeWorkout: { id: "kept" }, recoveredActiveWorkouts: [] });
    const current = gymState({ activeWorkout: active([set("s1")]), recoveredActiveWorkouts: [kept] });
    await applyRemote(current);
    await act(async () => { requestGymOpen({ draftId: "kept" }); });
    expect(loadGymState()).toMatchObject({ activeWorkout: { id: "w1" }, recoveredActiveWorkouts: [{ id: "kept" }] });
  });
});

it("adds a set to what another tab saved instead of replacing it", async () => {
  const shown = gymState({ activeWorkout: active([set("s1"), set("s2")]) });
  saveGymState(shown);
  await mount();
  await openGym();
  // Saved elsewhere, and this screen has not heard of it yet.
  saveGymState({ ...shown, activeWorkout: active([set("s1"), set("s2", { completed: true })]), history: [log("other", [bench([set("o", { completed: true })])], "2026-11-01T15:00:00.000Z")] });
  act(() => button("Log set 1").click());
  const saved = loadGymState();
  expect(saved.activeWorkout!.exercises[0].sets.map((item) => item.completed)).toEqual([true, true]);
  expect(saved.history.map((entry) => entry.id)).toEqual(["other"]);
  expect(saved.recoveredActiveWorkouts ?? []).toEqual([]);
});

describe("a device that cannot store Gym changes", () => {
  it("keeps the logged set when Gym is closed and resumed", async () => {
    saveGymState(gymState({ activeWorkout: active([set("s1")]) }));
    await mount();
    await openGym();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    try {
      act(() => button("Log set 1").click());
      expect(host.textContent).toContain("This isn’t saving.");
      act(() => button("Close Gym").click());
      await openGym();
      expect(button("Finish workout")).toBeTruthy();
    } finally { full.mockRestore(); }
  });
});
