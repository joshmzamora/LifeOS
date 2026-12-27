// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readGymScreen, gymSnapshotIsCurrent, announceGymSaved, defaultGymStateForProfile, formatGymDate, gymAfter, gymStateInUnit, loadGymState, mergeGymStates, repairGymHistory, saveGymState, type GymState, type GymWorkoutLog } from "./gym-model";

const GYM = "lifeos.profile-state.josh.v1:lifeos.gym.v1";
const good = (id: string): GymWorkoutLog => ({ id, name: "Push", startedAt: "2026-12-01T10:00:00Z", endedAt: "2026-12-01T11:00:00Z", notes: "", restSeconds: 90,
  exercises: [{ id: "e", exerciseId: "bench-press", name: "Bench", notes: "", sets: [{ id: `${id}-s`, weight: 100, reps: 5, rpe: null, completed: true }] }] });
const state = (...history: unknown[]): GymState => ({ ...defaultGymStateForProfile("josh"), history: history as GymWorkoutLog[] });

beforeEach(() => localStorage.clear());

describe("a damaged entry in past workouts", () => {
  it("is repaired or left out without touching the others", () => {
    const { history } = repairGymHistory(state(good("a"), null, { id: "b", name: "Pull", startedAt: "2026-12-02T10:00:00Z" }, { ...good("c"), exercises: [null, { id: "x", sets: [null, good("c").exercises[0].sets[0]] }] }, good("d")));
    expect(history.map(({ id }) => id)).toEqual(["a", "b", "c", "d"]);
    expect(history[0]).toEqual(good("a"));
    expect(history[1]).toMatchObject({ endedAt: "2026-12-02T10:00:00Z", exercises: [], notes: "" });
    expect(history[2].exercises).toMatchObject([{ id: "x", name: "Exercise", notes: "", sets: [{ id: "c-s", completed: true }] }]);
    expect(() => formatGymDate(repairGymHistory(state({ endedAt: "soon" })).history[0].endedAt)).not.toThrow();
  });

  it("leaves a sound Gym as the same object", () => {
    const sound = state(good("a"));
    expect(repairGymHistory(sound)).toBe(sound);
  });

  it("can be merged and converted from either side", () => {
    expect(mergeGymStates(state(good("a")), state(null, good("b"))).history.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(mergeGymStates(state(null, good("a")), state(good("b"))).history.map(({ id }) => id)).toEqual(["a", "b"]);
    expect(gymStateInUnit(state(null, good("a")), "kg").history).toHaveLength(1);
  });

  it("keeps the raw text before the first save that leaves something out", () => {
    const raw = JSON.stringify(state(good("a"), "?"));
    localStorage.setItem(GYM, raw);
    const loaded = loadGymState();
    expect(localStorage.getItem(GYM)).toBe(raw);
    expect(saveGymState(loaded)).toBe(true);
    expect(localStorage.getItem("lifeos.profile-state.josh.v1:lifeos.gym.unreadable-backup.v1")).toBe(raw);
  });

  it("doesn't read a sound copy of its own back, and still looks at one from elsewhere", () => {
    const first = state(good("a"));
    expect(saveGymState(first)).toBe(true);
    const parse = vi.spyOn(JSON, "parse");
    expect(saveGymState({ ...first, notes: "again" } as never)).toBe(true);
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
    // Another tab, or an older version, leaves something this page can't read.
    const raw = "{ damaged";
    localStorage.setItem(GYM, raw);
    expect(saveGymState(first)).toBe(true);
    expect(localStorage.getItem("lifeos.profile-state.josh.v1:lifeos.gym.unreadable-backup.v1")).toBe(raw);
  });

  it("hands what was saved to the other screens, and reads storage for any other event", () => {
    const saved = state(good("a"));
    expect(saveGymState(saved)).toBe(true);
    const newer = state(good("a"), good("b"));
    let heard: unknown;
    const listen = (event: Event) => { heard = gymAfter(event); };
    window.addEventListener("lifeos:gym-updated", listen);
    announceGymSaved(newer);
    expect(heard).toBe(newer);
    window.dispatchEvent(new Event("lifeos:gym-updated"));
    window.removeEventListener("lifeos:gym-updated", listen);
    expect((heard as typeof saved).history.map(({ id }) => id)).toEqual(["a"]);
  });
});

it("reuses only a matching saved snapshot, even if a second tab never updated the save mark", () => {
  localStorage.setItem(GYM, JSON.stringify(state(good("one"))));
  const first = loadGymState();
  expect(gymSnapshotIsCurrent(first)).toBe(true);
  localStorage.setItem(GYM, JSON.stringify(state(good("two"))));
  expect(gymSnapshotIsCurrent(first)).toBe(false);
  const next = loadGymState();
  expect(saveGymState(next)).toBe(true);
  expect(gymSnapshotIsCurrent(next)).toBe(true);
  localStorage.removeItem(GYM);
  expect(gymSnapshotIsCurrent(next)).toBe(false);
  expect(gymSnapshotIsCurrent(loadGymState())).toBe(false);
});

it("shares reads across Gym screens but rechecks the bytes and leaves editable loads independent", () => {
  localStorage.setItem(GYM, JSON.stringify(state(good("one"))));
  const first = readGymScreen();
  expect(readGymScreen()).toBe(first);
  const independent = loadGymState();
  independent.history.length = 0;
  expect(readGymScreen().history).toHaveLength(1);
  localStorage.setItem(GYM, JSON.stringify(state(good("two"))));
  expect(readGymScreen().history[0].id).toBe("two");
  localStorage.removeItem(GYM);
  expect(readGymScreen().history).toHaveLength(0);
});
