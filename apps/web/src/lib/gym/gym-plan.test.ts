import { expect, it } from "vitest";
import { buildPlan, starterPlan } from "./gym-plan";
import { defaultGymStateForProfile, EXERCISE_LIBRARY, gymRotation, selectGymSplit } from "./gym-model";

const base = defaultGymStateForProfile(null);
for (const days of [2, 3, 4] as const)
  for (const gear of ["gym", "machines", "dumbbells"] as const)
    for (const goal of ["strength", "muscle"] as const)
      for (const level of ["new", "regular"] as const) {
        it([days, gear, goal, level].join(" "), () => {
          const plan = buildPlan(base, { days, gear, goal, level });
          const rotation = gymRotation(plan);
          expect(rotation).toHaveLength(days);
          for (const routine of rotation) {
            expect(routine.exerciseIds).toHaveLength(level === "new" ? 4 : 5);
            expect(new Set(routine.exerciseIds).size).toBe(routine.exerciseIds.length);
            expect(routine.targets?.[routine.exerciseIds[0]].minReps).toBe(goal === "strength" ? 6 : 8);
            for (const id of routine.exerciseIds) {
              const lift = EXERCISE_LIBRARY.find(item => item.id === id);
              expect(lift).toBeDefined();
              if (gear === "machines") expect(["Machine", "Cable"]).toContain(lift?.equipment);
              if (gear === "dumbbells") expect(["Dumbbells", "Bodyweight"]).toContain(lift?.equipment);
              expect(routine.targets?.[id].sets).toBe(level === "new" ? 2 : 3);
            }
          }
        });
      }

it("preserves edits across switches without duplicating the saved plan", () => {
  const first = buildPlan(base, starterPlan);
  gymRotation(first)[0].name = "Monday";
  const other = selectGymSplit(first, "upper-lower");
  expect(gymRotation(other)).toEqual(base.routines);
  const again = buildPlan(other, starterPlan);
  expect(again.routines).toHaveLength(base.routines.length + 3);
  expect(gymRotation(again)[0].name).toBe("Monday");
  expect(again.history).toBe(base.history);
});
