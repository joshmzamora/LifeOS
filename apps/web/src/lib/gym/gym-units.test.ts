import { describe, expect, it } from "vitest";
import { defaultGymStateForProfile, mergeGymStates, type GymSet, type GymState, type GymUnit, type GymWorkoutLog } from "./gym-model";
import { convertSetUnit, convertWorkoutLogUnit } from "./gym-surface-helpers";

const set = (weight: number): GymSet => ({ id: "set-1", weight, reps: 5, rpe: null, completed: true });
const log = (id: string, weight: number): GymWorkoutLog => ({
  id, name: "Push", startedAt: "2026-11-02T15:00:00.000Z", endedAt: "2026-11-02T16:00:00.000Z", notes: "", restSeconds: 90,
  exercises: [{ id: `${id}-bench`, exerciseId: "bench-press", name: "Bench Press", notes: "", sets: [set(weight)] }],
});
const there = (weight: number, from: GymUnit, to: GymUnit) =>
  convertSetUnit(convertSetUnit(set(weight), from, to), to, from).weight;

describe("Gym unit switching", () => {
  it("returns every pound weight exactly after a look at kilograms", () => {
    const changed: number[] = [];
    for (let weight = 0.5; weight <= 700; weight += 0.5) if (there(weight, "lb", "kg") !== weight) changed.push(weight);
    expect(changed).toEqual([]);
  });

  it("returns every displayed kilogram weight exactly after a look at pounds", () => {
    const changed: number[] = [];
    for (let tenths = 1; tenths <= 3000; tenths++) if (there(tenths / 10, "kg", "lb") !== tenths / 10) changed.push(tenths / 10);
    expect(changed).toEqual([]);
  });

  it("does not duplicate a shared history when one device switched to kilograms", () => {
    const pounds: GymState = { ...defaultGymStateForProfile("josh"), history: [log("a", 135), log("b", 185)] };
    const kilograms: GymState = { ...pounds, unit: "kg", history: pounds.history.map((workout) => convertWorkoutLogUnit(workout, "lb", "kg")) };
    const merged = mergeGymStates(pounds, kilograms);
    expect(merged.history).toEqual(pounds.history);
  });
});
