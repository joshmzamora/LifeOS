import { describe, expect, it } from "vitest";
import { REC_CENTER_WEST_FACILITY, REC_CENTER_WEST_PROGRAM } from "./rec-center-west-program";
import { EXERCISE_LIBRARY, allGymExercises, copyGymRoutines } from "./gym-model";

describe("Rec Center West program", () => {
  it("publishes five West templates framed for the RCW facility", () => {
    expect(REC_CENTER_WEST_PROGRAM).toHaveLength(5);
    expect(REC_CENTER_WEST_PROGRAM.map((routine) => routine.id)).toEqual([
      "west-full-body",
      "west-push",
      "west-pull",
      "west-legs",
      "west-cardio-core",
    ]);
    expect(REC_CENTER_WEST_PROGRAM.every((routine) => routine.name.startsWith("West"))).toBe(true);
    expect(REC_CENTER_WEST_FACILITY.name).toBe("Rec Center West");
    expect(REC_CENTER_WEST_FACILITY.subtitle).toContain("Dining Hall West");
  });

  it("uses only dumbbell, bodyweight, cardio and court exercises RCW actually has", () => {
    const library = new Map(allGymExercises({ customExercises: [] }).map((exercise) => [exercise.id, exercise]));
    const allowedEquipment = new Set(["Dumbbells", "Bodyweight", "Cardio", "Courts"]);
    for (const routine of REC_CENTER_WEST_PROGRAM) {
      expect(routine.exerciseIds.length).toBeGreaterThan(0);
      for (const exerciseId of routine.exerciseIds) {
        const definition = library.get(exerciseId);
        expect(definition, `${routine.name} references unknown exercise ${exerciseId}`).toBeDefined();
        expect(allowedEquipment.has(definition!.equipment), `${exerciseId} needs ${definition!.equipment}, unavailable at RCW`).toBe(true);
      }
    }
    expect(EXERCISE_LIBRARY.some((exercise) => exercise.id === "treadmill")).toBe(true);
  });

  it("covers the RCW cardio floor in the cardio template", () => {
    const cardio = REC_CENTER_WEST_PROGRAM.find((routine) => routine.id === "west-cardio-core");
    expect(cardio?.exerciseIds).toEqual(
      expect.arrayContaining(["treadmill", "stationary-bike", "elliptical", "stair-climber"]),
    );
  });

  it("includes court sports in the library as cardio", () => {
    for (const id of ["badminton", "volleyball", "basketball"]) {
      const definition = EXERCISE_LIBRARY.find((exercise) => exercise.id === id);
      expect(definition?.muscle).toBe("Cardio");
      expect(definition?.equipment).toBe("Courts");
    }
  });

  it("copies templates under fresh IDs without mutating the published program", () => {
    const copies = copyGymRoutines(REC_CENTER_WEST_PROGRAM);
    expect(copies.map((routine) => routine.name)).toEqual(REC_CENTER_WEST_PROGRAM.map((routine) => routine.name));
    expect(copies.map((routine) => routine.id)).not.toEqual(REC_CENTER_WEST_PROGRAM.map((routine) => routine.id));
    for (const [index, copy] of copies.entries()) {
      expect(copy.exerciseIds).toEqual(REC_CENTER_WEST_PROGRAM[index].exerciseIds);
      expect(copy.exerciseIds).not.toBe(REC_CENTER_WEST_PROGRAM[index].exerciseIds);
    }
  });
});
