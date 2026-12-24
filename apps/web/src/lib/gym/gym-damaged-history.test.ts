// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { defaultGymStateForProfile, formatGymDate, gymStateInUnit, loadGymState, mergeGymStates, repairGymHistory, saveGymState, type GymState, type GymWorkoutLog } from "./gym-model";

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
});
