import type { GymRoutine, GymState } from "./gym-model";

export interface GymPlan {
  days: 2 | 3 | 4;
  goal: "strength" | "muscle";
  level: "new" | "regular";
  gear: "gym" | "dumbbells" | "machines";
}

export const starterPlan: GymPlan = { days: 3, goal: "muscle", level: "new", gear: "gym" };

export function savedPlan(state: GymState) {
  const p = state.personalPlan;
  return p && [2, 3, 4].includes(p.days) && ["strength", "muscle"].includes(p.goal)
    && ["new", "regular"].includes(p.level) && ["gym", "dumbbells", "machines"].includes(p.gear)
    ? p : undefined;
}

// Each column is a complete equipment option. The dumbbell column also uses a bench.
const moves = {
  squat: ["goblet-squat", "goblet-squat", "leg-press"],
  hinge: ["db-rdl", "db-rdl", "seated-leg-curl"],
  press: ["bench-press", "db-bench", "machine-chest-press"],
  incline: ["incline-db-press", "incline-db-press", "pec-deck"],
  overhead: ["machine-shoulder-press", "seated-db-shoulder-press", "machine-shoulder-press"],
  row: ["seated-cable-row", "one-arm-dumbbell-row", "chest-supported-row"],
  pull: ["lat-pulldown", "one-arm-dumbbell-row", "machine-pulldown"],
  lunge: ["walking-lunge", "walking-lunge", "leg-extension"],
  legs: ["leg-press", "bulgarian-split-squat", "leg-press"],
  calves: ["calf-raise", "standing-calf-raise", "calf-raise"],
  core: ["cable-crunch", "floor-crunch", "cable-crunch"],
  side: ["lateral-raise", "lateral-raise", "cable-lateral-raise"],
  rear: ["face-pulls", "db-reverse-fly", "reverse-pec-deck"],
  curl: ["db-curl", "hammer-curl", "machine-curl"],
  arms: ["triceps-pressdown", "db-overhead-extension", "triceps-pressdown"],
};
type Day = [string, ...(keyof typeof moves)[]];
const full: Day[] = [
  ["Full body A", "squat", "press", "row", "core", "side"],
  ["Full body B", "hinge", "overhead", "pull", "lunge", "curl"],
  ["Full body C", "legs", "incline", "row", "calves", "arms"],
];
const alternating: Day[] = [
  ["Upper 1", "press", "row", "overhead", "rear", "arms"],
  ["Lower 1", "squat", "hinge", "calves", "core", "lunge"],
  ["Upper 2", "pull", "incline", "side", "curl", "arms"],
  ["Lower 2", "hinge", "legs", "lunge", "core", "calves"],
];

// Stable IDs allow a return to the same plan without losing manual edits.
export function planPrefix(p: GymPlan) {
  return `plan-${p.days}-${p.goal}-${p.level}-${p.gear}-`;
}

export function buildPlan(state: GymState, p: GymPlan): GymState {
  const days = p.days === 4 ? alternating : full.slice(0, p.days);
  const column = { gym: 0, dumbbells: 1, machines: 2 }[p.gear];
  const beginner = p.level === "new";
  const strength = p.goal === "strength";
  const routines = [...state.routines];
  days.forEach(([name, ...slots], index) => {
    const id = planPrefix(p) + index;
    if (routines.some(item => item.id === id)) return;
    const used = slots.slice(0, beginner ? 4 : 5);
    const exerciseIds = used.map(slot => moves[slot][column]);
    const targets: GymRoutine["targets"] = {};
    used.forEach((slot, i) => {
      const main = ["squat", "hinge", "press", "row", "pull", "legs", "overhead"].includes(slot);
      const [minReps, maxReps] = !main ? [10, 15] : strength ? [6, 8] : [8, 12];
      targets[exerciseIds[i]] = { sets: beginner ? 2 : 3, minReps, maxReps };
    });
    routines.push({ id, name, exerciseIds, targets, restSeconds: strength ? 120 : 90 });
  });
  return { ...state, routines, split: "personal", personalPlan: p };
}
