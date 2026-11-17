import {
  type ActiveGymWorkout,
  type GymSet,
  type GymSetType,
  type GymState,
  type GymUnit,
  type GymWorkoutExercise,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";

export function numberFromInput(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function secondsLabel(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${remainder.toString().padStart(2, "0")}`;
}

export function cardioDurationLabel(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  if (!minutes) return `${remainder} sec`;
  return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`;
}

// Four decimal places in minutes distinguish every whole second while keeping
// mobile inputs readable. Remove only conversion noise near whole seconds;
// preserve intentionally entered fractional-second durations.
export function cardioMinutesInputValue(seconds: number | null | undefined): number | null {
  return seconds == null ? null : Number((seconds / 60).toFixed(4));
}

export function cardioSecondsFromMinutes(minutes: number | null): number | null {
  if (minutes == null || !Number.isFinite(minutes) || minutes <= 0) return null;
  const seconds = minutes * 60;
  const nearestSecond = Math.round(seconds);
  return Math.abs(seconds - nearestSecond) <= 0.0031 ? nearestSecond || null : seconds;
}

// A Done gesture or keyboard submission is idempotent. Only the explicit
// completion button can reverse an already logged set.
export function setCompletionAction(completed: boolean, intent: "toggle" | "complete"): "complete" | "undo" | "unchanged" {
  if (!completed) return "complete";
  return intent === "toggle" ? "undo" : "unchanged";
}

// Editing a logged set must never leave a completed flag on missing required data.
// Optional weight, distance and other cardio metrics remain independently editable.
export function hasRequiredGymSetValues(set: GymSet, isCardio: boolean): boolean {
  const required = isCardio ? set.cardio?.durationSeconds : set.reps;
  return typeof required === "number" && Number.isFinite(required) && required > 0;
}

export function patchGymSet(set: GymSet, patch: Partial<GymSet>, isCardio: boolean): GymSet {
  const updated = { ...set, ...patch };
  return updated.completed && !hasRequiredGymSetValues(updated, isCardio)
    ? { ...updated, completed: false }
    : updated;
}

export function supersetLabel(active: ActiveGymWorkout, group: string | undefined): string | null {
  if (!group) return null;
  const groups = [...new Set(
    active.exercises
      .map((exercise) => exercise.supersetGroup)
      .filter((value): value is string => Boolean(value)),
  )];
  const index = groups.indexOf(group);
  return index >= 0 ? `Superset ${String.fromCharCode(65 + index)}` : "Superset";
}

export function finishLog(active: ActiveGymWorkout): GymWorkoutLog {
  return {
    id: active.id,
    routineId: active.routineId,
    name: active.name,
    startedAt: active.startedAt,
    endedAt: new Date().toISOString(),
    notes: active.notes,
    restSeconds: active.restSeconds,
    exercises: active.exercises,
  };
}

/** A rapid second Finish must not append the same session twice. */
export function recordFinishedWorkout(current: GymState, log: GymWorkoutLog): GymState {
  if (current.activeWorkout?.id !== log.id || current.history.some((item) => item.id === log.id)) return current;
  return { ...current, activeWorkout: null, history: [log, ...current.history] };
}

/** Workout duration is rounded to minutes; wake only when that label changes. */
export function millisecondsUntilWorkoutMinuteChange(startedAt: string, now: number): number {
  const started = Date.parse(startedAt);
  if (!Number.isFinite(started)) return 60_000;
  const phase = ((now - started + 30_000) % 60_000 + 60_000) % 60_000;
  return 60_000 - phase + 25;
}

/** Apply quick-weight taps to the latest pending workout, not render-captured weight. */
export function incrementWorkoutSetWeight(workout: ActiveGymWorkout, exerciseId: string, setId: string, delta: number): ActiveGymWorkout {
  if (!workout.exercises.some((exercise) => exercise.id === exerciseId && exercise.sets.some((set) => set.id === setId))) return workout;
  return {
    ...workout,
    exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
      ...exercise,
      sets: exercise.sets.map((set) => set.id === setId
        ? { ...set, weight: roundWeight((set.weight ?? 0) + delta) }
        : set),
    }),
  };
}

export function previousRoutineLog(state: GymState, routineId: string): GymWorkoutLog | undefined {
  return state.history.find((workout) => workout.routineId === routineId
    && workout.exercises.some((exercise) => exercise.sets.some((set) => set.completed)));
}

function convertNumber(value: number | null, factor: number): number | null {
  if (value === null) return null;
  return Math.round(value * factor * 10) / 10;
}

export function convertExercise(exercise: GymWorkoutExercise, factor: number): GymWorkoutExercise {
  return {
    ...exercise,
    sets: exercise.sets.map((set) => ({ ...set, weight: convertNumber(set.weight, factor) })),
  };
}

export function convertSetUnit(set: GymSet, source: GymUnit, target: GymUnit): GymSet {
  if (source === target) return set;
  const factor = source === "lb" ? 0.45359237 : 2.2046226218;
  return { ...set, weight: convertNumber(set.weight, factor) };
}

export function convertWorkoutLogUnit(log: GymWorkoutLog, source: GymUnit, target: GymUnit): GymWorkoutLog {
  if (source === target) return log;
  const factor = source === "lb" ? 0.45359237 : 2.2046226218;
  return { ...log, exercises: log.exercises.map((exercise) => convertExercise(exercise, factor)) };
}

export function convertBodyweightDraft(value: string, source: GymUnit, target: GymUnit): string {
  if (source === target || !value.trim()) return value;
  const weight = numberFromInput(value);
  if (weight === null) return value;
  const factor = source === "lb" ? 0.45359237 : 2.2046226218;
  return String(Math.round(weight * factor * 10) / 10);
}

function recordedExerciseSets(history: GymWorkoutLog[], exerciseId: string): { sets: GymSet[]; fallback: GymSet } | undefined {
  // A finished session may still contain unfinished sets. Copy only recorded
  // performances, falling back to an older session if none were completed.
  for (const workout of history) {
    const exercise = workout.exercises.find((item) => item.exerciseId === exerciseId);
    if (!exercise) continue;
    const completed = exercise.sets.filter((set) => set.completed);
    if (!completed.length) continue;
    return { sets: exercise.sets, fallback: completed[completed.length - 1] };
  }
  return undefined;
}

export function previousSet(history: GymWorkoutLog[], exerciseId: string, setIndex: number): GymSet | undefined {
  const recorded = recordedExerciseSets(history, exerciseId);
  return recorded?.sets[setIndex]?.completed ? recorded.sets[setIndex] : recorded?.fallback;
}

/** Resolve all displayed rows with one history lookup, then reuse while set inputs change. */
export function previousSetsForExercise(history: GymWorkoutLog[], exerciseId: string, setCount: number): Array<GymSet | undefined> {
  const recorded = recordedExerciseSets(history, exerciseId);
  return Array.from({ length: setCount }, (_, index) =>
    recorded?.sets[index]?.completed ? recorded.sets[index] : recorded?.fallback);
}

export function previousSetDisplayLabel(set: GymSet | undefined): string {
  if (!set || set.weight === null || set.reps === null) return "—";
  return `${set.weight} × ${set.reps}`;
}

export function previousSetLabel(history: GymWorkoutLog[], exerciseId: string, setIndex: number): string {
  return previousSetDisplayLabel(previousSet(history, exerciseId, setIndex));
}

export function setType(set: GymSet): GymSetType {
  return set.type ?? "working";
}

export function setBadge(set: GymSet, index: number): string {
  if (setType(set) === "warmup") return "W";
  if (setType(set) === "drop") return "D";
  if (setType(set) === "failure") return "F";
  return `${index + 1}`;
}

export function setTypeName(type: GymSetType): string {
  if (type === "warmup") return "Warm-up";
  if (type === "drop") return "Drop set";
  if (type === "failure") return "To failure";
  return "Working set";
}

export function roundWeight(value: number): number {
  return Math.max(0, Math.round(value * 10) / 10);
}

export function plateBreakdown(
  target: number,
  bar: number,
  unit: GymUnit,
): { plates: Array<{ weight: number; count: number }>; remainder: number } {
  const available = unit === "lb" ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25];
  let perSide = Math.max(0, (target - bar) / 2);
  const plates: Array<{ weight: number; count: number }> = [];
  for (const weight of available) {
    const count = Math.floor((perSide + 0.0001) / weight);
    if (count > 0) {
      plates.push({ weight, count });
      perSide -= count * weight;
    }
  }
  return { plates, remainder: Math.round(perSide * 100) / 100 };
}
