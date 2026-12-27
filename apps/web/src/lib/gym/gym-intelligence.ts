import type {
  GymRoutine,
  GymState,
  GymWorkoutLog,
} from "./gym-model";
import { gymRotation, workoutDurationMinutes } from "./gym-model";

export interface GymRoutineRecommendation {
  routineId: string;
  routineName: string;
  estimatedMinutes: number;
  ready: boolean;
  recoveryHours: number;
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
  const rotation = gymRotation(state);
  if (!rotation.length) return undefined;
  const latest = history.find(workout => rotation.some(day => day.id === workout.routineId));
  const index = rotation.findIndex(day => day.id === latest?.routineId);
  return rotation[(index + 1) % rotation.length];
}

// Gym previews need just an ID. Keep the first match on tied timestamps,
// as the stable sort in the full recommendation does.
export function nextGymRoutineId(state: GymState): string | undefined {
  if (!state.routines.length) return undefined;
  const rotation = gymRotation(state);
  if (!rotation.length) return undefined;
  const ids = new Set(rotation.map(day => day.id));
  let latest = -Infinity;
  let id: string | undefined;
  for (const log of state.history) {
    if (!log.routineId || !ids.has(log.routineId)) continue;
    const time = timestamp(log.endedAt);
    if (time > latest) { latest = time; id = log.routineId; }
  }
  const index = rotation.findIndex(day => day.id === id);
  return rotation[(index + 1) % rotation.length].id;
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
