import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
export type GymUnit = "lb" | "kg";
export type GymSetType = "working" | "warmup" | "drop" | "failure";

export interface GymCardioMetrics {
  durationSeconds: number | null;
  distanceKm: number | null;
  inclinePercent?: number | null;
  level?: number | null;
  calories?: number | null;
}

export interface GymExerciseDefinition {
  id: string;
  name: string;
  muscle: string;
  equipment: string;
}

export interface GymSet {
  id: string;
  weight: number | null;
  reps: number | null;
  rpe: number | null;
  completed: boolean;
  type?: GymSetType;
  cardio?: GymCardioMetrics;
}

export interface GymWorkoutExercise {
  id: string;
  exerciseId: string;
  name: string;
  notes: string;
  sets: GymSet[];
  supersetGroup?: string;
  targetReps?: { min: number; max: number };
}

export interface GymExerciseTarget {
  sets: number;
  minReps: number;
  maxReps: number;
}

export interface GymRoutine {
  id: string;
  name: string;
  exerciseIds: string[];
  restSeconds: number;
  targets?: Record<string, GymExerciseTarget>;
}

export interface ActiveGymWorkout {
  id: string;
  routineId?: string;
  name: string;
  startedAt: string;
  notes: string;
  restSeconds: number;
  restEndsAt?: number;
  exercises: GymWorkoutExercise[];
}

export interface GymWorkoutLog extends Omit<ActiveGymWorkout, "restEndsAt"> {
  endedAt: string;
}

export interface BodyweightEntry {
  id: string;
  date: string;
  weight: number;
}

export interface GymLocation {
  latitude: number;
  longitude: number;
  radiusMeters: number;
  label: string;
  autoOpen: boolean;
}

export interface GymState {
  version: 1;
  unit: GymUnit;
  routines: GymRoutine[];
  customExercises: GymExerciseDefinition[];
  activeWorkout: ActiveGymWorkout | null;
  history: GymWorkoutLog[];
  bodyweight: BodyweightEntry[];
  location: GymLocation | null;
}

export interface ExerciseRecord {
  exerciseId: string;
  name: string;
  heaviestWeight: number;
  bestSetVolume: number;
  lastPerformedAt: string;
}

export interface GymCardioSummary {
  completedIntervals: number;
  durationSeconds: number;
  distanceKm: number;
  calories: number;
}

const STORAGE_KEY = "lifeos.gym.v1";

export const EXERCISE_LIBRARY: GymExerciseDefinition[] = [
  { id: "smith-bench", name: "Smith Bench Press", muscle: "Chest", equipment: "Smith machine" },
  { id: "bench-press", name: "Bench Press", muscle: "Chest", equipment: "Barbell" },
  { id: "seated-db-shoulder-press", name: "Seated Dumbbell Shoulder Press", muscle: "Shoulders", equipment: "Dumbbells" },
  { id: "side-lateral-raises", name: "Side Lateral Raises", muscle: "Shoulders", equipment: "Dumbbells" },
  { id: "triceps-pressdowns", name: "Triceps Pressdowns", muscle: "Triceps", equipment: "Cable" },
  { id: "overhead-triceps-extension", name: "Overhead Triceps Extension", muscle: "Triceps", equipment: "Cable" },
  { id: "bent-over-row", name: "Bent-over Row", muscle: "Back", equipment: "Barbell" },
  { id: "pull-ups", name: "Pull Ups", muscle: "Back", equipment: "Bodyweight" },
  { id: "barbell-shrugs", name: "Barbell Shrugs", muscle: "Traps", equipment: "Barbell" },
  { id: "face-pulls", name: "Face Pulls", muscle: "Shoulders", equipment: "Cable" },
  { id: "barbell-curl", name: "Barbell Curl", muscle: "Biceps", equipment: "Barbell" },
  { id: "dumbbell-hammer-curl", name: "Dumbbell Hammer Curl", muscle: "Biceps", equipment: "Dumbbells" },
  { id: "squats", name: "Squats", muscle: "Quads", equipment: "Barbell" },
  { id: "romanian-deadlifts", name: "Romanian Deadlifts", muscle: "Hamstrings", equipment: "Barbell" },
  { id: "leg-curl", name: "Leg Curl", muscle: "Hamstrings", equipment: "Machine" },
  { id: "hanging-leg-raise", name: "Hanging Leg Raise", muscle: "Core", equipment: "Bodyweight" },
  { id: "incline-db-press", name: "Incline Dumbbell Press", muscle: "Chest", equipment: "Dumbbells" },
  { id: "pec-deck", name: "Pec Deck", muscle: "Chest", equipment: "Machine" },
  { id: "lat-pulldown", name: "Lat Pulldown", muscle: "Back", equipment: "Cable" },
  { id: "assisted-pullup", name: "Assisted Pull-Up", muscle: "Back", equipment: "Machine" },
  { id: "seated-cable-row", name: "Seated Cable Row", muscle: "Back", equipment: "Cable" },
  { id: "chest-supported-row", name: "Chest-Supported Row", muscle: "Back", equipment: "Machine" },
  { id: "machine-shoulder-press", name: "Machine Shoulder Press", muscle: "Shoulders", equipment: "Machine" },
  { id: "lateral-raise", name: "Lateral Raise", muscle: "Shoulders", equipment: "Dumbbells" },
  { id: "reverse-pec-deck", name: "Reverse Pec Deck", muscle: "Shoulders", equipment: "Machine" },
  { id: "triceps-pressdown", name: "Triceps Pressdown", muscle: "Triceps", equipment: "Cable" },
  { id: "overhead-triceps", name: "Overhead Cable Triceps Extension", muscle: "Triceps", equipment: "Cable" },
  { id: "db-curl", name: "Dumbbell Curl", muscle: "Biceps", equipment: "Dumbbells" },
  { id: "hammer-curl", name: "Hammer Curl", muscle: "Biceps", equipment: "Dumbbells" },
  { id: "smith-squat", name: "Smith Squat", muscle: "Quads", equipment: "Smith machine" },
  { id: "leg-press", name: "Leg Press", muscle: "Quads", equipment: "Machine" },
  { id: "bulgarian-split-squat", name: "Bulgarian Split Squat", muscle: "Quads", equipment: "Dumbbells" },
  { id: "leg-extension", name: "Leg Extension", muscle: "Quads", equipment: "Machine" },
  { id: "smith-rdl", name: "Smith Romanian Deadlift", muscle: "Hamstrings", equipment: "Smith machine" },
  { id: "db-rdl", name: "Dumbbell Romanian Deadlift", muscle: "Hamstrings", equipment: "Dumbbells" },
  { id: "seated-leg-curl", name: "Seated Leg Curl", muscle: "Hamstrings", equipment: "Machine" },
  { id: "lying-leg-curl", name: "Lying Leg Curl", muscle: "Hamstrings", equipment: "Machine" },
  { id: "hip-abduction", name: "Hip Abduction", muscle: "Glutes", equipment: "Machine" },
  { id: "hip-thrust", name: "Hip Thrust", muscle: "Glutes", equipment: "Smith machine" },
  { id: "calf-raise", name: "Calf Raise", muscle: "Calves", equipment: "Machine" },
  { id: "cable-crunch", name: "Cable Crunch", muscle: "Core", equipment: "Cable" },
  { id: "hanging-knee-raise", name: "Hanging Knee Raise", muscle: "Core", equipment: "Bodyweight" },
  { id: "plank", name: "Plank", muscle: "Core", equipment: "Bodyweight" },
  { id: "treadmill", name: "Treadmill", muscle: "Cardio", equipment: "Cardio" },
  { id: "stair-climber", name: "Stair Climber", muscle: "Cardio", equipment: "Cardio" },
];

const DEFAULT_ROUTINES: GymRoutine[] = [
  {
    id: "upper-a",
    name: "Upper A",
    exerciseIds: ["smith-bench", "lat-pulldown", "seated-cable-row", "machine-shoulder-press", "lateral-raise", "triceps-pressdown", "db-curl"],
    restSeconds: 90,
  },
  {
    id: "lower-a",
    name: "Lower A",
    exerciseIds: ["smith-squat", "db-rdl", "leg-press", "seated-leg-curl", "calf-raise", "cable-crunch"],
    restSeconds: 90,
  },
  {
    id: "upper-b",
    name: "Upper B",
    exerciseIds: ["incline-db-press", "assisted-pullup", "chest-supported-row", "pec-deck", "lateral-raise", "hammer-curl", "overhead-triceps"],
    restSeconds: 90,
  },
  {
    id: "lower-b",
    name: "Lower B",
    exerciseIds: ["smith-rdl", "bulgarian-split-squat", "leg-extension", "lying-leg-curl", "hip-abduction", "calf-raise", "hanging-knee-raise"],
    restSeconds: 90,
  },
];


/** Published reference program from Joel's three-day workout sheet.
 * This is a shareable template, never a read of Joel's private logs or edits.
 */
function prescribedRoutine(
  id: string,
  name: string,
  exercises: Array<[id: string, sets: number, minReps: number, maxReps: number]>,
): GymRoutine {
  return {
    id,
    name,
    exerciseIds: exercises.map(([exerciseId]) => exerciseId),
    restSeconds: 90,
    targets: Object.fromEntries(exercises.map(([exerciseId, sets, minReps, maxReps]) => [
      exerciseId, { sets, minReps, maxReps },
    ])),
  };
}

export const JOEL_PROGRAM: GymRoutine[] = [
  prescribedRoutine("joel-push", "Push", [
    ["bench-press", 3, 5, 7],
    ["seated-db-shoulder-press", 3, 6, 8],
    ["incline-db-press", 3, 8, 10],
    ["side-lateral-raises", 2, 10, 12],
    ["triceps-pressdowns", 2, 8, 10],
    ["overhead-triceps-extension", 2, 8, 10],
  ]),
  prescribedRoutine("joel-pull", "Pull", [
    ["bent-over-row", 3, 5, 7],
    ["pull-ups", 3, 6, 8],
    ["barbell-shrugs", 3, 8, 10],
    ["face-pulls", 2, 10, 12],
    ["barbell-curl", 2, 8, 10],
    ["dumbbell-hammer-curl", 2, 8, 10],
  ]),
  prescribedRoutine("joel-legs-abs", "Legs/Abs", [
    ["squats", 3, 6, 8],
    ["romanian-deadlifts", 2, 8, 10],
    ["leg-press", 2, 10, 12],
    ["leg-curl", 2, 10, 12],
    ["calf-raise", 4, 8, 10],
    ["hanging-leg-raise", 2, 10, 15],
  ]),
];

function cloneRoutine(routine: GymRoutine): GymRoutine {
  return {
    ...routine,
    exerciseIds: [...routine.exerciseIds],
    targets: routine.targets
      ? Object.fromEntries(Object.entries(routine.targets).map(([id, target]) => [id, { ...target }]))
      : undefined,
  };
}

/** Import routines under fresh IDs so future edits and repeated imports stay independent. */
export function copyGymRoutines(routines: readonly GymRoutine[]): GymRoutine[] {
  return routines.map((routine) => ({ ...cloneRoutine(routine), id: freshId("routine") }));
}

export function defaultGymStateForProfile(profileId: string | null): GymState {
  return {
    version: 1,
    unit: "lb",
    routines: (profileId === "joel" ? JOEL_PROGRAM : DEFAULT_ROUTINES).map(cloneRoutine),
    customExercises: [],
    activeWorkout: null,
    history: [],
    bodyweight: [],
    location: null,
  };
}

function freshId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

function blankSet(): GymSet {
  return { id: freshId("set"), weight: null, reps: null, rpe: null, completed: false, type: "working" };
}

function defaultState(): GymState {
  const profileId = typeof window === "undefined"
    ? null
    : resolvePersonalProfile(profileLocalStorage())?.id ?? null;
  return defaultGymStateForProfile(profileId);
}

export function isGymState(value: unknown): value is GymState {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<GymState>;
  return candidate.version === 1
    && (candidate.unit === "lb" || candidate.unit === "kg")
    && Array.isArray(candidate.routines)
    && Array.isArray(candidate.customExercises)
    && (candidate.activeWorkout == null || (typeof candidate.activeWorkout === "object" && Array.isArray(candidate.activeWorkout.exercises)))
    && Array.isArray(candidate.history)
    && Array.isArray(candidate.bodyweight);
}

export function loadGymState(): GymState {
  if (typeof window === "undefined") return defaultState();
  try {
    const parsed = JSON.parse(profileLocalStorage().getItem(STORAGE_KEY) ?? "null") as unknown;
    if (!isGymState(parsed)) return defaultState();
    const defaults = defaultState();
    // Upgrade untouched legacy Joel defaults only. Never discard edited routines,
    // an active session, or history during a profile's first upgraded load.
    const unusedLegacyDefaults = resolvePersonalProfile(profileLocalStorage())?.id === "joel"
      && JSON.stringify(parsed.routines) === JSON.stringify(DEFAULT_ROUTINES)
      && parsed.history.length === 0 && !parsed.activeWorkout;
    return {
      ...defaults,
      ...parsed,
      routines: unusedLegacyDefaults ? defaults.routines : parsed.routines,
    };
  } catch {
    return defaultState();
  }
}

/**
 * Existing profile-local keys remain authoritative for offline UI. Never silently
 * discard a damaged snapshot: preserve its raw bytes before writing replacement
 * state so the user can recover it. False lets the UI warn on denied storage.
 */
export function saveGymState(state: GymState): boolean {
  if (typeof window === "undefined") return false;
  try {
    const storage = profileLocalStorage();
    const previous = storage.getItem(STORAGE_KEY);
    if (previous !== null) {
      let valid = false;
      try { valid = isGymState(JSON.parse(previous)); } catch { /* Keep unreadable bytes. */ }
      if (!valid) {
        const backupKey = "lifeos.gym.unreadable-backup.v1";
        if (storage.getItem(backupKey) === null) storage.setItem(backupKey, previous);
        // Never overwrite the only recoverable copy if backup storage is denied.
        if (storage.getItem(backupKey) === null) return false;
      }
    }
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** Merge two explicitly selected snapshots without deleting either device's sessions.
 * Server versions retain their original IDs. Differing same-ID device versions
 * get recoverable copies rather than silently replacing a completed workout.
 */
export function mergeGymStates(remote: GymState, device: GymState): GymState {
  const history = remote.history.map((workout) => ({ ...workout }));
  const ids = new Map(history.map((workout) => [workout.id, workout]));
  for (const workout of device.history) {
    const existing = ids.get(workout.id);
    if (!existing) {
      history.push(workout);
      ids.set(workout.id, workout);
    } else if (JSON.stringify(existing) !== JSON.stringify(workout)) {
      const raw = JSON.stringify(workout);
      let hash = 2166136261;
      for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
      const recoveryId = `recovered-${workout.id}-${(hash >>> 0).toString(36)}`;
      if (!ids.has(recoveryId)) {
        const recovered = { ...workout, id: recoveryId, name: `${workout.name} (device copy)` };
        history.push(recovered);
        ids.set(recoveryId, recovered);
      }
    }
  }
  const byId = <T extends { id: string }>(server: T[], local: T[]) => {
    const result = [...server];
    const seen = new Set(server.map((item) => item.id));
    for (const item of local) if (!seen.has(item.id)) { result.push(item); seen.add(item.id); }
    return result;
  };
  return {
    ...remote,
    routines: byId(remote.routines, device.routines),
    customExercises: byId(remote.customExercises, device.customExercises),
    bodyweight: byId(remote.bodyweight, device.bodyweight).sort((a, b) => b.date.localeCompare(a.date)),
    history: history.sort((a, b) => b.endedAt.localeCompare(a.endedAt)),
    activeWorkout: remote.activeWorkout ?? device.activeWorkout,
  };
}

export function allGymExercises(state: GymState): GymExerciseDefinition[] {
  const seen = new Set<string>();
  return [...EXERCISE_LIBRARY, ...state.customExercises].filter((exercise) => {
    if (seen.has(exercise.id)) return false;
    seen.add(exercise.id);
    return true;
  });
}

export function isCardioExerciseDefinition(exercise: GymExerciseDefinition): boolean {
  return exercise.muscle.toLowerCase() === "cardio" || exercise.equipment.toLowerCase() === "cardio";
}

export function createWorkoutExercise(exercise: GymExerciseDefinition, previous?: GymWorkoutExercise): GymWorkoutExercise {
  // Reuse the most recent logged working-set structure so a routine does not
  // ask users to tap "Add set" repeatedly every time they train.
  const completedSets = previous?.sets.filter((set) => set.completed) ?? [];
  const sourceSets = completedSets.length ? completedSets.slice(0, 12) : previous?.sets.slice(0, 12) ?? [];
  const sets = sourceSets.length
    ? sourceSets.map((set) => ({
      ...blankSet(),
      weight: set.weight,
      reps: set.reps,
      cardio: set.cardio ? { ...set.cardio } : undefined,
      type: set.type ?? "working",
    }))
    : [blankSet()];
  return {
    id: freshId("exercise"),
    exerciseId: exercise.id,
    name: exercise.name,
    notes: previous?.notes ?? "",
    sets,
  };
}

export function createWorkoutFromRoutine(
  routine: GymRoutine,
  state: GymState,
  previousLog?: GymWorkoutLog,
): ActiveGymWorkout {
  const library = allGymExercises(state);
  const exercises = routine.exerciseIds
    .map((id) => library.find((exercise) => exercise.id === id))
    .filter((exercise): exercise is GymExerciseDefinition => Boolean(exercise))
    .map((exercise) => {
      const previous = previousLog?.exercises.find((item) => item.exerciseId === exercise.id);
      const created = createWorkoutExercise(exercise, previous);
      const target = routine.targets?.[exercise.id];
      if (!target) return created;
      const count = Math.max(1, Math.min(12, target.sets));
      const sets = Array.from({ length: count }, (_, index) =>
        created.sets[index] ?? createGymSet(created.sets[index - 1] ?? created.sets[created.sets.length - 1]));
      return {
        ...created,
        targetReps: { min: target.minReps, max: target.maxReps },
        sets,
      };
    });
  return {
    id: freshId("workout"),
    routineId: routine.id,
    name: routine.name,
    startedAt: new Date().toISOString(),
    notes: "",
    restSeconds: routine.restSeconds,
    exercises,
  };
}

export function createQuickWorkout(): ActiveGymWorkout {
  return {
    id: freshId("workout"),
    name: "Quick workout",
    startedAt: new Date().toISOString(),
    notes: "",
    restSeconds: 90,
    exercises: [],
  };
}

export function createGymSet(previous?: GymSet): GymSet {
  return {
    ...blankSet(),
    weight: previous?.weight ?? null,
    reps: previous?.reps ?? null,
    cardio: previous?.cardio ? { ...previous.cardio } : undefined,
  };
}

export function workoutVolume(workout: Pick<ActiveGymWorkout, "exercises">): number {
  return workout.exercises.reduce((total, exercise) => total + exercise.sets.reduce((setTotal, set) => {
    if (!set.completed || set.type === "warmup" || !set.weight || !set.reps) return setTotal;
    return setTotal + set.weight * set.reps;
  }, 0), 0);
}

export function completedSetCount(workout: Pick<ActiveGymWorkout, "exercises">): number {
  return workout.exercises.reduce(
    (total, exercise) => total + exercise.sets.filter((set) => set.completed).length,
    0,
  );
}

export function workoutCardioSummary(workout: Pick<ActiveGymWorkout, "exercises">): GymCardioSummary {
  let completedIntervals = 0;
  let durationSeconds = 0;
  let distanceKm = 0;
  let calories = 0;
  for (const exercise of workout.exercises) {
    for (const set of exercise.sets) {
      if (!set.completed || !set.cardio) continue;
      completedIntervals += 1;
      durationSeconds += Math.max(0, set.cardio.durationSeconds ?? 0);
      distanceKm += Math.max(0, set.cardio.distanceKm ?? 0);
      calories += Math.max(0, set.cardio.calories ?? 0);
    }
  }
  return {
    completedIntervals,
    durationSeconds,
    distanceKm: Math.round(distanceKm * 1_000) / 1_000,
    calories: Math.round(calories),
  };
}

export function workoutDurationMinutes(workout: GymWorkoutLog | ActiveGymWorkout, now = Date.now()): number {
  const start = Date.parse(workout.startedAt);
  const end = "endedAt" in workout ? Date.parse(workout.endedAt) : now;
  return Math.max(0, Math.round((end - start) / 60_000));
}

export function exerciseRecords(history: GymWorkoutLog[]): ExerciseRecord[] {
  const records = new Map<string, ExerciseRecord>();
  for (const workout of history) {
    for (const exercise of workout.exercises) {
      const existing = records.get(exercise.exerciseId) ?? {
        exerciseId: exercise.exerciseId,
        name: exercise.name,
        heaviestWeight: 0,
        bestSetVolume: 0,
        lastPerformedAt: workout.endedAt,
      };
      for (const set of exercise.sets) {
        if (!set.completed || set.type === "warmup" || (set.weight ?? 0) <= 0 || (set.reps ?? 0) <= 0) continue;
        const weight = set.weight ?? 0;
        const reps = set.reps ?? 0;
        existing.heaviestWeight = Math.max(existing.heaviestWeight, weight);
        existing.bestSetVolume = Math.max(existing.bestSetVolume, weight * reps);
      }
      if (Date.parse(workout.endedAt) > Date.parse(existing.lastPerformedAt)) {
        existing.lastPerformedAt = workout.endedAt;
      }
      if (existing.heaviestWeight > 0) records.set(exercise.exerciseId, existing);
    }
  }
  return [...records.values()].sort((left, right) => right.heaviestWeight - left.heaviestWeight || left.name.localeCompare(right.name));
}

export interface GymStrengthTrendPoint {
  workoutId: string;
  date: string;
  bestWeight: number;
  bestSetVolume: number;
  totalVolume: number;
}

/** Date-ordered completed strength performance, excluding warmups and cardio. */
export function exerciseStrengthTrend(
  history: GymWorkoutLog[],
  exerciseId: string,
  limit = 10,
): GymStrengthTrendPoint[] {
  const points: GymStrengthTrendPoint[] = [];
  for (const workout of history) {
    const exercises = workout.exercises.filter((item) => item.exerciseId === exerciseId);
    let bestWeight = 0;
    let bestSetVolume = 0;
    let totalVolume = 0;
    for (const exercise of exercises) for (const set of exercise.sets) {
      if (!set.completed || set.type === "warmup" || set.cardio || (set.weight ?? 0) <= 0 || (set.reps ?? 0) <= 0) continue;
      const volume = (set.weight ?? 0) * (set.reps ?? 0);
      bestWeight = Math.max(bestWeight, set.weight ?? 0);
      bestSetVolume = Math.max(bestSetVolume, volume);
      totalVolume += volume;
    }
    if (bestWeight > 0) points.push({
      workoutId: workout.id,
      date: workout.endedAt,
      bestWeight,
      bestSetVolume,
      totalVolume,
    });
  }
  return points.sort((a, b) => a.date.localeCompare(b.date)).slice(-Math.max(1, Math.floor(limit)));
}

export function latestExercisePerformance(history: GymWorkoutLog[], exerciseId: string): GymWorkoutExercise | undefined {
  for (const workout of history) {
    const exercise = workout.exercises.find((item) => item.exerciseId === exerciseId);
    if (exercise) return exercise;
  }
  return undefined;
}

export function workoutsInLastDays(history: GymWorkoutLog[], days: number): GymWorkoutLog[] {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  return history.filter((workout) => Date.parse(workout.endedAt) >= cutoff);
}

export function distanceMeters(
  first: Pick<GeolocationCoordinates, "latitude" | "longitude">,
  second: Pick<GeolocationCoordinates, "latitude" | "longitude">,
): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const earthRadius = 6_371_000;
  const lat1 = radians(first.latitude);
  const lat2 = radians(second.latitude);
  const deltaLat = radians(second.latitude - first.latitude);
  const deltaLon = radians(second.longitude - first.longitude);
  const a = Math.sin(deltaLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatWorkoutDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

export function formatGymDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: new Date(value).getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  }).format(new Date(value));
}
