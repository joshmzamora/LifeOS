import type { GymRoutine } from "./gym-model";

/**
 * Rec Center West templates. RCW's fitness floor is select cardio machines
 * plus free weights, with badminton/volleyball/basketball courts nearby —
 * so these routines use dumbbells, bodyweight, cardio machines and courts
 * only (no barbell racks or plate-loaded machines). Copies get fresh IDs
 * via copyGymRoutines, same as Joel's published program.
 */
export const REC_CENTER_WEST_FACILITY = {
  name: "Rec Center West",
  subtitle: "Next to Dining Hall West",
  features: ["Cardio space", "Free weights", "Multipurpose room", "Badminton & volleyball courts"],
} as const;

type Row = [exerciseId: string, sets: number, minReps: number, maxReps: number] | string;

function prescribed(id: string, name: string, rows: Row[]): GymRoutine {
  const exerciseIds: string[] = [];
  const targets: GymRoutine["targets"] = {};
  for (const row of rows) {
    if (typeof row === "string") {
      exerciseIds.push(row);
    } else {
      const [exerciseId, sets, minReps, maxReps] = row;
      exerciseIds.push(exerciseId);
      targets[exerciseId] = { sets, minReps, maxReps };
    }
  }
  return {
    id,
    name,
    exerciseIds,
    restSeconds: 90,
    ...(Object.keys(targets).length ? { targets } : {}),
  };
}

export const REC_CENTER_WEST_PROGRAM: GymRoutine[] = [
  prescribed("west-full-body", "West Dumbbell Full-Body", [
    ["goblet-squat", 3, 8, 12],
    ["incline-db-press", 3, 8, 12],
    ["one-arm-dumbbell-row", 3, 8, 12],
    ["db-rdl", 3, 8, 12],
    ["db-curl", 2, 10, 14],
    ["hanging-leg-raise", 2, 10, 15],
  ]),
  prescribed("west-push", "West Push", [
    ["incline-db-press", 3, 8, 10],
    ["seated-db-shoulder-press", 3, 8, 12],
    ["push-up", 2, 8, 15],
    ["side-lateral-raises", 3, 12, 15],
    ["db-overhead-extension", 2, 10, 14],
  ]),
  prescribed("west-pull", "West Pull", [
    ["one-arm-dumbbell-row", 3, 8, 12],
    ["pull-ups", 3, 6, 10],
    ["db-shrugs", 3, 10, 14],
    ["db-curl", 2, 10, 14],
    ["hammer-curl", 2, 10, 14],
  ]),
  prescribed("west-legs", "West Legs", [
    ["goblet-squat", 3, 8, 12],
    ["db-rdl", 3, 10, 12],
    ["walking-lunge", 2, 10, 16],
    ["bulgarian-split-squat", 2, 8, 12],
    ["standing-calf-raise", 3, 12, 20],
  ]),
  prescribed("west-cardio-core", "West Cardio + Core", [
    "treadmill",
    "stationary-bike",
    "elliptical",
    "stair-climber",
    ["plank", 3, 30, 60],
  ]),
];
