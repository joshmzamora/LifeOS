/**
 * What to lift next, and how it went. Double progression: reps climb to the top of the range, then the
 * weight goes up and the reps start over. Pure; gym-coach.test.ts has every rule.
 */
import { createGymSet, isCardioWorkoutExercise } from "./gym-model";
import type { ActiveGymWorkout, GymExerciseDefinition, GymExerciseTarget, GymSet, GymUnit, GymWorkoutExercise, GymWorkoutLog } from "./gym-model";

export type LoadGrid = { minimum: number; step: number };
export type LoadSettings = Record<string, LoadGrid>;

/** Use hundredths so a 1.25 kg dial never sticks on its own rounding error. */
export function adjacentLoad(value: number, direction: 1 | -1, grid: LoadGrid) {
  const base = Math.round(grid.minimum * 100), step = Math.round(grid.step * 100);
  const position = (Math.round(value * 100) - base) / step;
  const index = direction > 0 ? Math.floor(position) + 1 : Math.ceil(position) - 1;
  if (index < 0) return direction > 0 ? grid.minimum : 0;
  return (base + index * step) / 100;
}

export interface CoachPlan {
  /** up: more weight. reps: same weight, more reps. down: lighter. again: the same. first: nothing to go by. */
  kind: "up" | "reps" | "down" | "again" | "first";
  /** One per working set of last time; the last one stands for any further set. */
  sets: Array<{ weight: number | null; reps: number }>;
  /** Said to the person, under the exercise. */
  line: string;
  /** Last time's working sets, "100 × 10, 10, 9". */
  last: string | null;
}

const USUAL = { min: 8, max: 12 };
/** Adding more than this at once is too much; two extra reps come first. */
const BIG_JUMP = .1;
/** After this long, start where you were instead of adding. */
const LONG_BREAK_MS = 28 * 86_400_000;

const isWorkingType = (set: GymSet) => !set.cardio && (!set.type || set.type === "working" || set.type === "failure");
const isWorking = (set: GymSet) => set.completed && isWorkingType(set) && (set.reps ?? 0) > 0;
const number = (value: number) => `${Math.round(value * 100) / 100}`;

// Preview, Start and the active lift ask the same question for different lifts.
// History edits replace the array. Keep only the latest usable entry per lift,
// never the advice itself, which depends on today's date, unit and rep target.
type Performance = { exercise: GymWorkoutExercise; at: number };
const latestByHistory = new WeakMap<GymWorkoutLog[], Map<string, Performance>>();

function lastTime(history: GymWorkoutLog[], exerciseId: string): Performance | undefined {
  let latest = latestByHistory.get(history);
  if (!latest) {
    latest = new Map<string, Performance>();
    for (const log of history) {
      const at = Date.parse(log.endedAt);
      if (!Number.isFinite(at)) continue;
      for (const exercise of log.exercises) {
        const previous = latest.get(exercise.exerciseId);
        if (previous && previous.at >= at) continue;
        if (exercise.sets.some(isWorking)) latest.set(exercise.exerciseId, { exercise, at });
      }
    }
    latestByHistory.set(history, latest);
  }
  return latest.get(exerciseId);
}

export function coachPlan(history: GymWorkoutLog[], exerciseId: string, unit: GymUnit, target?: Pick<GymExerciseTarget, "minReps" | "maxReps">, now = Date.now(), grid?: LoadGrid): CoachPlan {
  const plan = suggest(history, exerciseId, unit, target, now, grid);
  if (!grid || plan.kind === "first" || plan.kind === "up" || plan.kind === "down") return plan;
  // Changing machines can make yesterday's number unavailable. Never round a
  // repeat or a failed set up. Leave manual loads alone if nothing fits below.
  let adjusted = false;
  const sets = plan.sets.map(set => {
    if (!set.weight) return set;
    const available = loadAtMost(set.weight, grid);
    if (!available || available === set.weight) return set;
    adjusted = true;
    return { ...set, weight: available };
  });
  return adjusted ? { ...plan, sets, line: "Rounded down to match your equipment." } : plan;
}

function loadAtMost(value: number, grid: LoadGrid) {
  const base = Math.round(grid.minimum * 100), step = Math.round(grid.step * 100);
  const level = Math.floor((Math.floor(value * 100 + 1e-7) - base) / step);
  return level < 0 ? 0 : (base + level * step) / 100;
}

function suggest(history: GymWorkoutLog[], exerciseId: string, unit: GymUnit, target: Pick<GymExerciseTarget, "minReps" | "maxReps"> | undefined, now: number, grid?: LoadGrid): CoachPlan {
  const range = target ? { min: target.minReps, max: target.maxReps } : USUAL;
  const previous = lastTime(history, exerciseId);
  if (!previous) return { kind: "first", sets: [{ weight: null, reps: range.min }], line: "First time. Pick a weight you could lift twice more.", last: null };

  const sets = previous.exercise.sets.filter(isWorking).map((set) => ({ weight: set.weight || null, reps: set.reps!, failed: set.type === "failure" || (set.rpe ?? 0) >= 10 }));
  const [{ weight }] = sets;
  const steady = sets.every((set) => set.weight === weight);
  const reps = sets.map((set) => set.reps);
  const last = !steady ? sets.map((set) => `${set.weight ? number(set.weight) : "0"} × ${set.reps}`).join(", ")
    : weight ? `${number(weight)} × ${reps.join(", ")}` : `${reps.join(", ")} reps`;
  const same = sets.map(({ weight: each, reps: count }) => ({ weight: each, reps: count }));
  if (now - previous.at > LONG_BREAK_MS) return { kind: "again", sets: same, line: "It’s been a while. Start where you were.", last };
  if (sets.some(({ failed }) => failed)) return { kind: "again", sets: same, line: "You gave it everything last time. Same again, cleaner.", last };

  const step = grid?.step ?? (unit === "kg" ? 2.5 : 5);
  if (weight && steady) {
    if (reps.every((count) => count < range.min - 2) && weight > step * 2) {
      const lighter = grid ? loadAtMost(weight * .9, grid) : Math.max(step, Math.floor(weight * .9 / step) * step);
      if (!lighter) return { kind: "again", sets: same, line: "No lower load available. Check your equipment settings.", last };
      return { kind: "down", sets: reps.map(() => ({ weight: lighter, reps: range.min })), line: `Down ${number(weight - lighter)} ${unit}, so you can get to ${range.min}.`, last };
    }
    const heavier = grid ? adjacentLoad(weight, 1, grid) : weight + step;
    const jump = Math.round((heavier - weight) * 100) / 100;
    if (grid && weight < grid.minimum) return { kind: "again", sets: same, line: "Last weight was below your minimum. Check the load.", last };
    const top = jump / weight > BIG_JUMP ? range.max + 2 : range.max;
    // A set left out says nothing about being ready for more.
    const all = previous.exercise.sets.every((set) => set.completed || !isWorkingType(set));
    if (all && reps.every((count) => count >= top)) {
      return { kind: "up", sets: reps.map(() => ({ weight: heavier, reps: range.min })), line: `Up ${number(jump)} ${unit}. You hit ${Math.min(...reps)} on every set.`, last };
    }
    return { kind: "reps", sets: reps.map((count) => ({ weight, reps: count >= top ? count : count + 1 })), line: reps.every((count) => count >= top) ? "Same weight. Do every set this time." : "Same weight. One more rep than last time.", last };
  }
  // Without weight, reps are the only way up. Different weights each keep their own.
  return { kind: "reps", sets: same.map((set) => ({ ...set, reps: set.weight && set.reps >= range.max ? set.reps : set.reps + 1 })), line: weight || !steady ? "Same weights. One more rep than last time." : "One more rep than last time.", last };
}

/** The plan for one working set, counted from zero. */
export const planFor = (plan: CoachPlan, index: number) => plan.sets[Math.min(Math.max(index, 0), plan.sets.length - 1)];
/** Which working set this is; -1 for a warm-up or drop set, which the plan leaves alone. */
export function workingIndex(exercise: GymWorkoutExercise, setId: string): number {
  const working = exercise.sets.filter((set) => !set.type || set.type === "working");
  return working.findIndex((set) => set.id === setId);
}

export function planExercise(exercise: GymWorkoutExercise, history: GymWorkoutLog[], unit: GymUnit, definition?: GymExerciseDefinition, equipment?: LoadSettings): GymWorkoutExercise {
  if (isCardioWorkoutExercise(exercise, definition)) return exercise;
  const plan = coachPlan(history, exercise.exerciseId, unit, exercise.targetReps && { minReps: exercise.targetReps.min, maxReps: exercise.targetReps.max }, undefined, equipment?.[`${unit}:${exercise.exerciseId}`]);
  // A routine that doesn't say how many sets gets as many as last time, wherever that was, or three.
  const count = plan.last ? plan.sets.length : 3;
  const sets = !exercise.targetReps && exercise.sets.length === 1 && !exercise.sets[0].completed
    ? [exercise.sets[0], ...Array.from({ length: count - 1 }, () => createGymSet(exercise.sets[0]))] : exercise.sets;
  const planned = { ...exercise, sets };
  return {
    ...planned,
    sets: sets.map((set) => {
      const index = workingIndex(planned, set.id);
      if (index < 0 || set.completed) return set;
      const { weight, reps } = planFor(plan, index);
      return { ...set, weight: plan.last ? weight : set.weight, reps };
    }),
  };
}

/** Fills a new workout with the plan, so a set done as planned is one tap. */
export function withPlan(workout: ActiveGymWorkout, history: GymWorkoutLog[], unit: GymUnit, library: GymExerciseDefinition[], equipment?: LoadSettings): ActiveGymWorkout {
  return { ...workout, exercises: workout.exercises.map((exercise) => planExercise(exercise, history, unit, library.find(({ id }) => id === exercise.exerciseId), equipment)) };
}

export interface Stop { exerciseId: string; setId: string }

/** Where to go after a set: the next one here, the partner of a superset, then whatever is still open. */
export function nextStop(workout: Pick<ActiveGymWorkout, "exercises">, after: Stop): Stop | null {
  const { exercises } = workout;
  const at = exercises.findIndex((exercise) => exercise.id === after.exerciseId);
  if (at < 0) return null;
  const open = (exercise: GymWorkoutExercise) => {
    const set = exercise.sets.find((item) => !item.completed);
    return set ? { exerciseId: exercise.id, setId: set.id } : null;
  };
  const done = (exercise: GymWorkoutExercise) => exercise.sets.filter((set) => set.completed).length;
  const current = exercises[at];
  if (current.supersetGroup) {
    // The one that is furthest behind; the first of the group when they are level.
    const group = exercises.filter((exercise) => exercise.supersetGroup === current.supersetGroup && open(exercise)).sort((left, right) => done(left) - done(right));
    if (group.length) return open(group[0]);
  }
  return open(current) ?? [...exercises.slice(at + 1), ...exercises.slice(0, at)].map(open).find(Boolean) ?? null;
}

/**
 * Where to go once an exercise is finished. In order, that is clear. After doing things out of order it is
 * anyone's guess, since the machine that was taken may be free now, so ask, with the skipped one first.
 */
export function afterExercise(workout: Pick<ActiveGymWorkout, "exercises">, after: Stop): { stop: Stop | null; ask: boolean } {
  const stop = nextStop(workout, after);
  const at = workout.exercises.findIndex(({ id }) => id === after.exerciseId);
  const isOpen = (exercise: GymWorkoutExercise) => exercise.sets.some((set) => !set.completed);
  const open = workout.exercises.filter(isOpen);
  const together = workout.exercises.find(({ id }) => id === stop?.exerciseId)?.supersetGroup;
  if (!stop || stop.exerciseId === after.exerciseId || together && together === workout.exercises[at]?.supersetGroup) return { stop, ask: false };
  const skipped = workout.exercises.slice(0, Math.max(0, at)).find(isOpen);
  if (!skipped) return { stop, ask: false };
  return { stop: { exerciseId: skipped.id, setId: skipped.sets.find((set) => !set.completed)!.id }, ask: open.length > 1 };
}

export interface Gain { name: string; from: string; to: string; record: boolean }

const best = (sets: GymSet[]) => sets.filter(isWorking).reduce<GymSet | null>((top, set) =>
  !top || (set.weight ?? 0) > (top.weight ?? 0) || ((set.weight ?? 0) === (top.weight ?? 0) && set.reps! > top.reps!) ? set : top, null);
const label = (set: GymSet) => set.weight ? `${number(set.weight)} × ${set.reps}` : `${set.reps} reps`;

/** What went up since last time, records first. `history` is everything before this workout. */
export function workoutGains(log: Pick<GymWorkoutLog, "id" | "exercises">, history: GymWorkoutLog[]): Gain[] {
  const before = history.filter((item) => item.id !== log.id);
  return log.exercises.flatMap((exercise): Gain[] => {
    const now = best(exercise.sets);
    const then = best(lastTime(before, exercise.exerciseId)?.exercise.sets ?? []);
    if (!now || !then) return [];
    const heavier = (now.weight ?? 0) - (then.weight ?? 0);
    if (heavier < 0 || (heavier === 0 && now.reps! <= then.reps!)) return [];
    const ever = best(before.flatMap((item) => item.exercises.filter(({ exerciseId }) => exerciseId === exercise.exerciseId).flatMap(({ sets }) => sets)));
    return [{ name: exercise.name, from: label(then), to: label(now), record: Boolean(ever && (now.weight ?? 0) > (ever.weight ?? 0)) }];
  }).sort((left, right) => Number(right.record) - Number(left.record));
}

/** Use the same per-set plan as the logger. Show the first change, even when
 * the first set is already at the top of the range. Never count a warm-up. */
export function recapTargets(log: GymWorkoutLog, unit: GymUnit, equipment?: LoadSettings) {
  const session = [log];
  return log.exercises.flatMap(exercise => {
    const completed = exercise.sets.filter(isWorking);
    if (!completed.length) return [];
    const target = exercise.targetReps;
    const plan = coachPlan(session, exercise.exerciseId, unit,
      target && { minReps: target.min, maxReps: target.max }, Date.parse(log.endedAt),
      equipment?.[`${unit}:${exercise.exerciseId}`]);
    if (plan.kind === "first") return [];
    const working = exercise.sets.filter(isWorkingType);
    const rows = completed.map((set, index) => {
      const next = planFor(plan, index);
      const value = (weight: number | null, reps: number) => weight ? `${number(weight)} ${unit} × ${reps}` : `${reps} reps`;
      return { position: working.indexOf(set) + 1, today: value(set.weight, set.reps!), next: value(next.weight, next.reps) };
    });
    const changed = rows.findIndex(row => row.today !== row.next);
    const index = Math.max(changed, 0);
    const reason = plan.kind === "reps" && changed < 0 && working.length === completed.length
      ? "Repeat these sets." : plan.line;
    return [{ id: exercise.id, name: exercise.name, rows, index, reason, partial: working.length !== completed.length }];
  });
}
