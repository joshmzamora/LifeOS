/**
 * What to lift next, and how it went. Double progression: reps climb to the top of the range, then the
 * weight goes up and the reps start over. Pure; gym-coach.test.ts has every rule.
 */
import { createGymSet } from "./gym-model";
import type { ActiveGymWorkout, GymExerciseTarget, GymSet, GymUnit, GymWorkoutExercise, GymWorkoutLog } from "./gym-model";

export interface CoachPlan {
  /** up: more weight. reps: same weight, more reps. again: the same. first: nothing to go by. */
  kind: "up" | "reps" | "again" | "first";
  weight: number | null;
  /** One per set of last time; the last one stands for any further set. */
  reps: number[];
  /** Said to the person, under the exercise. */
  line: string;
  /** Last time's working sets, "100 × 10, 10, 9". */
  last: string | null;
}

const USUAL = { min: 8, max: 12 };
/** Adding more than this at once is too much; two extra reps come first. */
const BIG_JUMP = .1;

const isWorking = (set: GymSet) => set.completed && !set.cardio && (!set.type || set.type === "working" || set.type === "failure") && (set.reps ?? 0) > 0;
const number = (value: number) => `${Math.round(value * 100) / 100}`;

function lastTime(history: GymWorkoutLog[], exerciseId: string): GymWorkoutExercise | undefined {
  let found: GymWorkoutExercise | undefined;
  let at = -Infinity;
  for (const log of history) {
    const time = Date.parse(log.endedAt);
    if (!(time > at)) continue;
    const exercise = log.exercises.find((item) => item.exerciseId === exerciseId && item.sets.some(isWorking));
    if (exercise) { found = exercise; at = time; }
  }
  return found;
}

export function coachPlan(history: GymWorkoutLog[], exerciseId: string, unit: GymUnit, target?: Pick<GymExerciseTarget, "minReps" | "maxReps">): CoachPlan {
  const range = target ? { min: target.minReps, max: target.maxReps } : USUAL;
  const sets = lastTime(history, exerciseId)?.sets.filter(isWorking) ?? [];
  if (!sets.length) return { kind: "first", weight: null, reps: [range.min], line: "First time. Pick a weight you could lift twice more.", last: null };

  const weight = Math.max(...sets.map((set) => set.weight ?? 0)) || null;
  const reps = sets.map((set) => set.reps!);
  const last = weight ? `${number(weight)} × ${reps.join(", ")}` : `${reps.join(", ")} reps`;
  // Lighter sets don't say the heavy ones are ready.
  const steady = sets.every((set) => (set.weight ?? 0) === (weight ?? 0));
  if (sets.some((set) => set.type === "failure" || (set.rpe ?? 0) >= 10)) return { kind: "again", weight, reps, line: "You gave it everything last time. Same again, cleaner.", last };

  const step = unit === "kg" ? 2.5 : 5;
  const top = weight && step / weight > BIG_JUMP ? range.max + 2 : range.max;
  if (weight && steady && reps.every((count) => count >= top)) {
    return { kind: "up", weight: weight + step, reps: [range.min], line: `Up ${number(step)} ${unit}. You hit ${Math.min(...reps)} on every set.`, last };
  }
  const next = reps.map((count) => count >= top ? count : count + 1);
  return { kind: "reps", weight, reps: next, line: weight ? "Same weight. One more rep than last time." : "One more rep than last time.", last };
}

/** Fills a new workout with the plan, so a set done as planned is one tap. */
export function withPlan(workout: ActiveGymWorkout, history: GymWorkoutLog[], unit: GymUnit): ActiveGymWorkout {
  return {
    ...workout,
    exercises: workout.exercises.map((exercise) => {
      if (exercise.sets.some((set) => set.cardio)) return exercise;
      const plan = coachPlan(history, exercise.exerciseId, unit, exercise.targetReps && { minReps: exercise.targetReps.min, maxReps: exercise.targetReps.max });
      let working = -1;
      // A new exercise without a prescription gets three sets instead of a single blank one.
      const sets = plan.kind === "first" && !exercise.targetReps && exercise.sets.length === 1 && !exercise.sets[0].completed
        ? [exercise.sets[0], createGymSet(exercise.sets[0]), createGymSet(exercise.sets[0])] : exercise.sets;
      return {
        ...exercise,
        sets: sets.map((set) => {
          if (set.type && set.type !== "working") return set;
          working += 1;
          return { ...set, weight: plan.weight ?? set.weight, reps: plan.reps[Math.min(working, plan.reps.length - 1)] };
        }),
      };
    }),
  };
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
    const partners = [...exercises.slice(at + 1), ...exercises.slice(0, at)].filter((exercise) => exercise.supersetGroup === current.supersetGroup && open(exercise) && done(exercise) < done(current));
    if (partners.length) return open(partners[0]);
  }
  return open(current) ?? [...exercises.slice(at + 1), ...exercises.slice(0, at)].map(open).find(Boolean) ?? null;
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
    const then = best(lastTime(before, exercise.exerciseId)?.sets ?? []);
    if (!now || !then) return [];
    const heavier = (now.weight ?? 0) - (then.weight ?? 0);
    if (heavier < 0 || (heavier === 0 && now.reps! <= then.reps!)) return [];
    const ever = best(before.flatMap((item) => item.exercises.filter(({ exerciseId }) => exerciseId === exercise.exerciseId).flatMap(({ sets }) => sets)));
    return [{ name: exercise.name, from: label(then), to: label(now), record: Boolean(ever && (now.weight ?? 0) > (ever.weight ?? 0)) }];
  }).sort((left, right) => Number(right.record) - Number(left.record));
}
