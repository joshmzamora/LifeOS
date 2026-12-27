import { describe, expect, it } from "vitest";
import { allGymExercises } from "./gym-model";
import { swapChoices } from "./gym-swaps";

const library = allGymExercises({ customExercises: [] });
const lift = (id: string) => library.find(item => item.id === id)!;

describe("exercise swaps", () => {
  it("puts vertical pulls ahead of rows and moves existing lifts to the end", () => {
    const choices = ["lat-pulldown", "chest-supported-row", "machine-pulldown"].map(lift);
    const { ordered, similar } = swapChoices(choices[0], choices, new Set(["lat-pulldown"]));
    expect(ordered).toEqual([...choices].reverse());
    expect(similar.has("chest-supported-row")).toBe(false);
    expect(similar.has("machine-pulldown")).toBe(true);
  });

  it("prefers a different station within the same movement", () => {
    const choices = ["pec-deck", "incline-db-press", "push-up"].map(lift);
    expect(swapChoices(lift("db-bench"), choices, new Set()).ordered).toEqual([...choices].reverse());
  });

  it("does not infer movement from custom exercise names", () => {
    const source = { ...lift("db-bench"), id: "custom-1" };
    expect(swapChoices(source, library, new Set()).similar.size).toBe(0);
  });
});
