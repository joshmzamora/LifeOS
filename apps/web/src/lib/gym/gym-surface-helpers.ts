import { matchingSet } from "./gym-training";
import {
  convertGymWeight,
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
  // Many keyboards type a comma for the decimal point.
  const parsed = Number(/^\s*\d*,\d*\s*$/.test(value) ? value.replace(",", ".") : value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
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

export function previousRoutineLog(state: GymState, routineId: string): GymWorkoutLog | undefined {
  return state.history.find((workout) => workout.routineId === routineId
    && workout.exercises.some((exercise) => exercise.sets.some((set) => set.completed)));
}

export function convertExercise(exercise: GymWorkoutExercise, source: GymUnit, target: GymUnit): GymWorkoutExercise {
  return { ...exercise, sets: exercise.sets.map((set) => convertSetUnit(set, source, target)) };
}

export function convertSetUnit(set: GymSet, source: GymUnit, target: GymUnit): GymSet {
  if (source === target || set.weight === null) return set;
  return { ...set, weight: convertGymWeight(set.weight, source, target) };
}

export function convertWorkoutLogUnit(log: GymWorkoutLog, source: GymUnit, target: GymUnit): GymWorkoutLog {
  if (source === target) return log;
  return { ...log, exercises: log.exercises.map((exercise) => convertExercise(exercise, source, target)) };
}

export function convertBodyweightDraft(value: string, source: GymUnit, target: GymUnit): string {
  if (source === target || !value.trim()) return value;
  const weight = numberFromInput(value);
  if (weight === null) return value;
  return String(convertGymWeight(weight, source, target));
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

export function previousSet(history: GymWorkoutLog[], exerciseId: string, setIndex: number, sets?: GymSet[]): GymSet | undefined {
  const recorded = recordedExerciseSets(history, exerciseId);
  if (sets && recorded) return matchingSet(recorded.sets, sets, setIndex, true);
  return recorded?.sets[setIndex]?.completed ? recorded.sets[setIndex] : recorded?.fallback;
}

export function previousSetDisplayLabel(set: GymSet | undefined): string {
  if (!set || set.reps === null) return "—";
  if (set.weight === null) return `${set.reps} reps`;
  return `${set.weight} × ${set.reps}`;
}

export function setType(set: GymSet): GymSetType {
  return set.type ?? "working";
}

/** A new weight is meant for the sets after this one too, except ones that were already different. */
export function setsToCarryTo(exercise: GymWorkoutExercise, setId: string): string[] {
  const at = exercise.sets.findIndex((set) => set.id === setId);
  const set = exercise.sets[at];
  if (!set) return [];
  return exercise.sets.slice(at + 1).filter((later) => !later.completed && later.weight === set.weight && setType(later) === setType(set)).map(({ id }) => id);
}

export function setBadge(set: GymSet, index: number): string {
  if (setType(set) === "warmup") return "W";
  if (setType(set) === "drop") return "D";
  if (setType(set) === "failure") return "F";
  return `${index + 1}`;
}

/** Hundredths keep the 1.25 kg step exact; rounding still removes float noise. */
export function roundWeight(value: number): number {
  return Math.max(0, Math.round(value * 100) / 100);
}

export const plateSizes = {
  lb: [45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
} as const;

export function plateBreakdown(
  target: number,
  bar: number,
  unit: GymUnit,
): { plates: Array<{ weight: number; count: number }>; remainder: number } {
  const available = plateSizes[unit];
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

/** One lazy index per immutable history. Today's sets stay live for undo and edits. */
export function createRecordCheck(history: GymWorkoutLog[], unit: GymUnit) {
  type Best = { weight: number; volume: number };
  let records: Map<string, Best> | undefined;
  function include(best: Best, set: GymSet) {
    if (setType(set) === "warmup") return;
    const weight = set.weight ?? 0;
    best.weight = Math.max(best.weight, weight);
    best.volume = Math.max(best.volume, weight * (set.reps ?? 0));
  }
  return (active: ActiveGymWorkout, exerciseId: string, weight: number | null, reps: number | null, type: GymSetType) => {
    if (type === "warmup" || weight === null || reps === null) return null;
    if (!records) {
      records = new Map();
      for (const workout of history) for (const exercise of workout.exercises) {
        for (const set of exercise.sets) {
          if (!set.completed) continue;
          let best = records.get(exercise.exerciseId);
          if (!best) records.set(exercise.exerciseId, best = { weight: 0, volume: 0 });
          include(best, set);
        }
      }
    }
    const previous = records.get(exerciseId);
    if (!previous) return null;
    const best = { ...previous };
    for (const exercise of active.exercises) {
      if (exercise.exerciseId !== exerciseId) continue;
      for (const set of exercise.sets) if (set.completed) include(best, set);
    }
    if (best.weight <= 0) return null;
    if (weight > best.weight) return `Weight PR · ${weight} ${unit} × ${reps}`;
    if (weight * reps > best.volume) return `Set PR · ${weight} ${unit} × ${reps}`;
    return null;
  };
}
