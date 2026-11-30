import type {
  GymRoutine,
  GymState,
  GymUnit,
  GymWorkoutExercise,
  GymWorkoutLog,
} from "./gym-model";
import { workoutDurationMinutes } from "./gym-model";

export interface GymRoutineRecommendation {
  routineId: string;
  routineName: string;
  estimatedMinutes: number;
  ready: boolean;
  recoveryHours: number;
  reason: string;
}

export interface ExerciseProgressionSuggestion {
  exerciseId: string;
  kind: "increase" | "hold" | "recover";
  increment: number;
  targetWeight?: number;
  reason: string;
}

export interface CardioEffort {
  exerciseId: string;
  durationMinutes: number;
  distanceKm?: number;
  inclinePercent?: number;
  level?: number;
  calories?: number;
}

function timestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function routineDurationEstimate(routine: GymRoutine, sortedHistory: GymWorkoutLog[]): number {
  const recent: GymWorkoutLog[] = [];
  for (const workout of sortedHistory) {
    if (workout.routineId !== routine.id) continue;
    recent.push(workout);
    if (recent.length === 5) break;
  }
  const durations = recent
    .map((workout) => workoutDurationMinutes(workout))
    .filter((minutes) => minutes >= 15 && minutes <= 180)
    .sort((a, b) => a - b);
  if (durations.length > 0) return durations[Math.floor(durations.length / 2)];
  return Math.min(90, Math.max(40, 20 + routine.exerciseIds.length * 7));
}

function nextRoutine(state: GymState, history: GymWorkoutLog[]): GymRoutine | undefined {
  if (state.routines.length === 0) return undefined;
  const latest = history.find((workout) => workout.routineId);
  if (!latest?.routineId) return state.routines[0];
  const index = state.routines.findIndex((routine) => routine.id === latest.routineId);
  return index < 0 ? state.routines[0] : state.routines[(index + 1) % state.routines.length];
}

export function recommendNextGymRoutine(
  state: GymState,
  now = new Date(),
  minimumRecoveryHours = 20,
): GymRoutineRecommendation | null {
  if (!state.routines.length) return null;
  // Parse each timestamp once, sort once, and share the ordered history
  // between rotation, recovery and duration estimation.
  const history = state.history.map(workout => ({ workout, time: timestamp(workout.endedAt) }))
    .sort((a, b) => b.time - a.time).map(entry => entry.workout);
  const routine = nextRoutine(state, history);
  if (!routine) return null;
  const latest = history[0];
  const hours = latest
    ? Math.max(0, (now.getTime() - timestamp(latest.endedAt)) / 3_600_000)
    : Number.POSITIVE_INFINITY;
  const ready = !latest || hours >= minimumRecoveryHours;
  return {
    routineId: routine.id,
    routineName: routine.name,
    estimatedMinutes: routineDurationEstimate(routine, history),
    ready,
    recoveryHours: Number.isFinite(hours) ? Math.round(hours * 10) / 10 : Number.POSITIVE_INFINITY,
    reason: ready
      ? latest
        ? `Next in rotation · ${Math.floor(hours)}h since your last workout`
        : "Ready"
      : `Recovery first · about ${Math.ceil(minimumRecoveryHours - hours)}h to go`,
  };
}

function workingSets(exercise: GymWorkoutExercise) {
  return exercise.sets.filter((set) => set.completed && set.type !== "warmup" && (set.reps ?? 0) > 0);
}

function latestExerciseLog(history: GymWorkoutLog[], exerciseId: string): GymWorkoutExercise | undefined {
  let latest: GymWorkoutExercise | undefined;
  let latestTime = -Infinity;
  for (const workout of history) {
    const time = timestamp(workout.endedAt);
    if (time <= latestTime) continue;
    const exercise = workout.exercises.find(item => item.exerciseId === exerciseId);
    if (exercise) { latest = exercise; latestTime = time; }
  }
  return latest;
}

export function suggestExerciseProgression(
  history: GymWorkoutLog[],
  exerciseId: string,
  unit: GymUnit,
  targetRepCeiling = 10,
): ExerciseProgressionSuggestion | null {
  const latest = latestExerciseLog(history, exerciseId);
  if (!latest) return null;
  const sets = workingSets(latest);
  if (sets.length === 0) return null;
  const increment = unit === "kg" ? 2.5 : 5;
  const weights = sets.map((set) => set.weight ?? 0).filter((weight) => weight > 0);
  const maxWeight = weights.length > 0 ? Math.max(...weights) : 0;
  const allAtCeiling = sets.every((set) => (set.reps ?? 0) >= targetRepCeiling && set.type !== "failure");
  const failure = sets.some((set) => set.type === "failure" || (set.rpe ?? 0) >= 10);

  if (failure) {
    return {
      exerciseId,
      kind: "recover",
      increment: 0,
      targetWeight: maxWeight || undefined,
      reason: "A recent working set reached failure. Repeat the load before adding weight.",
    };
  }
  if (allAtCeiling && maxWeight > 0) {
    return {
      exerciseId,
      kind: "increase",
      increment,
      targetWeight: Math.round((maxWeight + increment) * 10) / 10,
      reason: `All working sets reached ${targetRepCeiling}+ reps. Add ${increment} ${unit}.`,
    };
  }
  return {
    exerciseId,
    kind: "hold",
    increment: 0,
    targetWeight: maxWeight || undefined,
    reason: `Keep the current load until your working sets reach ${targetRepCeiling} reps cleanly.`,
  };
}

function nonNegativeFinite(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function cardioTrainingLoad(effort: CardioEffort): number {
  const duration = nonNegativeFinite(effort.durationMinutes);
  const inclineMultiplier = 1 + nonNegativeFinite(effort.inclinePercent) / 20;
  const levelMultiplier = 1 + nonNegativeFinite(effort.level) / 40;
  const distanceBonus = nonNegativeFinite(effort.distanceKm) * 4;
  return Math.round((duration * inclineMultiplier * levelMultiplier + distanceBonus) * 10) / 10;
}
