import type { GymExerciseDefinition } from "./gym-model";

// Group by movement, not by name. For example a leg curl and a dumbbell
// curl have nothing in common. Unknown custom lifts stay searchable.
const families = [
  ["smith-bench", "bench-press", "db-bench", "machine-chest-press", "incline-db-press", "push-up"],
  ["pec-deck", "cable-fly"],
  ["bent-over-row", "chest-supported-row", "one-arm-dumbbell-row", "seated-cable-row", "smith-row"],
  ["pull-ups", "lat-pulldown", "assisted-pullup", "machine-pulldown"],
  ["seated-db-shoulder-press", "machine-shoulder-press", "barbell-shoulder-press"],
  ["lateral-raise", "side-lateral-raises", "cable-lateral-raise"],
  ["face-pulls", "reverse-pec-deck", "db-reverse-fly"],
  ["barbell-shrugs", "db-shrugs"],
  ["barbell-curl", "db-curl", "hammer-curl", "dumbbell-hammer-curl", "cable-curl", "machine-curl"],
  ["overhead-triceps-extension", "overhead-triceps", "db-overhead-extension"],
  ["triceps-pressdowns", "triceps-pressdown"],
  ["squats", "smith-squat", "goblet-squat", "leg-press", "bodyweight-squat"],
  ["bulgarian-split-squat", "walking-lunge", "reverse-lunge"],
  ["romanian-deadlifts", "smith-rdl", "db-rdl"],
  ["seated-leg-curl", "lying-leg-curl", "leg-curl"],
  ["hip-thrust", "glute-bridge", "barbell-hip-thrust"],
  ["calf-raise", "standing-calf-raise", "bodyweight-calf-raise"],
  ["hanging-knee-raise", "hanging-leg-raise"],
  ["cable-crunch", "floor-crunch"],
];

export function swapChoices(source: GymExerciseDefinition, choices: GymExerciseDefinition[], added: Set<string>) {
  const family = families.find(group => group.includes(source.id));
  const similar = new Set(family);
  const rank = (lift: GymExerciseDefinition) => {
    if (added.has(lift.id)) return 6;
    if (lift.muscle !== source.muscle) return 5;
    return (similar.has(lift.id) ? 0 : 2) + Number(lift.equipment === source.equipment);
  };
  return { similar, ordered: [...choices].sort((a, b) => rank(a) - rank(b)) };
}
