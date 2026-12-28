import { planPrefix, savedPlan, type GymPlan } from "./gym-plan";
import { mergeState } from "@/lib/storage/merge-state";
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

export type GymSplit = "upper-lower" | "ppl" | "all" | "personal";

export interface GymState {
  /** A view of the routine library, independent of past and active sessions. */
  split?: GymSplit;
  personalPlan?: GymPlan;
  version: 1;
  unit: GymUnit;
  routines: GymRoutine[];
  customExercises: GymExerciseDefinition[];
  activeWorkout: ActiveGymWorkout | null;
  /** Conflicting unfinished sessions awaiting an explicit resume (optional for old snapshots). */
  recoveredActiveWorkouts?: ActiveGymWorkout[];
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

export const GYM_STORAGE_KEY = "lifeos.gym.v1";
/** How many saves of each app launch the saved Gym includes: "launch:count,launch:count". A save over
 * a missing or unreadable Gym starts over, because it holds none of what was there before. */
const GYM_SAVE_MARK_KEY = "lifeos.gym.save-mark.v1";
/** Data saved before marks existed. */
export const FIRST_GYM_SAVE_MARK = "first:1";
const GYM_SAVE_MARK_LAUNCHES = 20;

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
  { id: "goblet-squat", name: "Goblet Squat", muscle: "Quads", equipment: "Dumbbells" },
  { id: "one-arm-dumbbell-row", name: "One-arm Dumbbell Row", muscle: "Back", equipment: "Dumbbells" },
  { id: "walking-lunge", name: "Walking Lunge", muscle: "Quads", equipment: "Dumbbells" },
  { id: "push-up", name: "Push-up", muscle: "Chest", equipment: "Bodyweight" },
  { id: "db-overhead-extension", name: "Dumbbell Overhead Extension", muscle: "Triceps", equipment: "Dumbbells" },
  { id: "db-shrugs", name: "Dumbbell Shrugs", muscle: "Traps", equipment: "Dumbbells" },
  { id: "standing-calf-raise", name: "Standing Calf Raise", muscle: "Calves", equipment: "Dumbbells" },
  { id: "db-bench", name: "Dumbbell Bench Press", muscle: "Chest", equipment: "Dumbbells" },
  { id: "machine-chest-press", name: "Machine Chest Press", muscle: "Chest", equipment: "Machine" },
  { id: "cable-fly", name: "Cable Fly", muscle: "Chest", equipment: "Cable" },
  { id: "smith-row", name: "Smith Machine Row", muscle: "Back", equipment: "Smith machine" },
  { id: "machine-pulldown", name: "Machine Pulldown", muscle: "Back", equipment: "Machine" },
  { id: "barbell-shoulder-press", name: "Barbell Shoulder Press", muscle: "Shoulders", equipment: "Barbell" },
  { id: "cable-lateral-raise", name: "Cable Lateral Raise", muscle: "Shoulders", equipment: "Cable" },
  { id: "db-reverse-fly", name: "Dumbbell Reverse Fly", muscle: "Shoulders", equipment: "Dumbbells" },
  { id: "cable-curl", name: "Cable Curl", muscle: "Biceps", equipment: "Cable" },
  { id: "machine-curl", name: "Machine Curl", muscle: "Biceps", equipment: "Machine" },
  { id: "bodyweight-squat", name: "Bodyweight Squat", muscle: "Quads", equipment: "Bodyweight" },
  { id: "reverse-lunge", name: "Reverse Lunge", muscle: "Quads", equipment: "Bodyweight" },
  { id: "glute-bridge", name: "Glute Bridge", muscle: "Glutes", equipment: "Bodyweight" },
  { id: "barbell-hip-thrust", name: "Barbell Hip Thrust", muscle: "Glutes", equipment: "Barbell" },
  { id: "bodyweight-calf-raise", name: "Bodyweight Calf Raise", muscle: "Calves", equipment: "Bodyweight" },
  { id: "floor-crunch", name: "Floor Crunch", muscle: "Core", equipment: "Bodyweight" },
  { id: "stationary-bike", name: "Stationary Bike", muscle: "Cardio", equipment: "Cardio" },
  { id: "elliptical", name: "Elliptical", muscle: "Cardio", equipment: "Cardio" },
  { id: "badminton", name: "Badminton", muscle: "Cardio", equipment: "Courts" },
  { id: "volleyball", name: "Volleyball", muscle: "Cardio", equipment: "Courts" },
  { id: "basketball", name: "Basketball", muscle: "Cardio", equipment: "Courts" },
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

const splits = { "upper-lower": DEFAULT_ROUTINES, ppl: JOEL_PROGRAM };

export function currentGymSplit(state: GymState): GymSplit {
  if (state.split === "personal") {
    const plan = savedPlan(state);
    if (plan && state.routines.some(day => day.id.startsWith(planPrefix(plan)))) return "personal";
  }
  // Only infer a split for an unmixed, complete legacy library.
  for (const id of ["upper-lower", "ppl"] as const) {
    const plan = splits[id];
    if (state.split !== id && !(state.split == null && plan.length === state.routines.length)) continue;
    if (plan.every(day => state.routines.some(routine => day.id === routine.id))) return id;
  }
  return "all";
}

export function gymRotation(state: GymState): GymRoutine[] {
  const split = currentGymSplit(state);
  if (split === "all") return state.routines;
  if (split === "personal") {
    const prefix = planPrefix(state.personalPlan!);
    return state.routines.filter(day => day.id.startsWith(prefix));
  }
  return state.routines.filter(routine => splits[split].some(day => day.id === routine.id));
}

export function selectGymSplit(state: GymState, split: GymSplit): GymState {
  if (currentGymSplit(state) === split) return state;
  if (split === "all" || split === "personal") return { ...state, split };
  // Stable day IDs preserve exercise edits and workout history across switches.
  const missing = splits[split].filter(day => !state.routines.some(routine => routine.id === day.id));
  return { ...state, split, routines: [...state.routines, ...missing.map(cloneRoutine)] };
}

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
    && Array.isArray(candidate.bodyweight)
    && (candidate.recoveredActiveWorkouts === undefined || (
      Array.isArray(candidate.recoveredActiveWorkouts)
      && candidate.recoveredActiveWorkouts.every((workout) => workout && typeof workout === "object" && Array.isArray(workout.exercises))
    ));
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isDate = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value));

function isReadableLog(log: unknown): boolean {
  return isRecord(log) && isText(log.id) && isText(log.name) && isText(log.notes) && isDate(log.startedAt) && isDate(log.endedAt)
    && Array.isArray(log.exercises) && log.exercises.every((exercise) => isRecord(exercise) && isText(exercise.id)
      && isText(exercise.name) && isText(exercise.notes) && Array.isArray(exercise.sets) && exercise.sets.every(isRecord));
}

/** True when repairing leaves something out that is not just empty. */
function hasUnreadableParts(state: GymState): boolean {
  // Check in place. Copying every exercise and set array on each dial press
  // creates a pile of short-lived arrays for a long workout history.
  const badSet = (value: unknown) => value != null && !isRecord(value);
  const badExercise = (value: unknown): boolean => value != null && (!isRecord(value)
    || (Array.isArray(value.sets) ? value.sets.some(badSet) : badSet(value.sets)));
  const badLog = (value: unknown): boolean => value != null && (!isRecord(value)
    || (Array.isArray(value.exercises) ? value.exercises.some(badExercise) : badExercise(value.exercises)));
  return Array.isArray(state.history) ? state.history.some(badLog) : badLog(state.history);
}

/** One damaged past workout must not take the whole log down. Fill in what is missing and leave
 * out only what can't be read. A sound Gym comes back as the same object. */
export function repairGymHistory(state: GymState): GymState {
  if (state.history.every(isReadableLog)) return state;
  const text = (value: unknown, fallback = "") => isText(value) ? value : fallback;
  const records = (value: unknown) => Array.isArray(value) ? value.filter(isRecord) : [];
  return { ...state, history: state.history.filter(isRecord).map((log: unknown) => {
    if (isReadableLog(log)) return log as GymWorkoutLog;
    const saved = log as Record<string, unknown>;
    const endedAt = [saved.endedAt, saved.startedAt].find(isDate) ?? new Date(0).toISOString();
    return {
      ...saved, id: text(saved.id, recoveryId("repaired", "workout", saved)), name: text(saved.name, "Workout"), notes: text(saved.notes),
      startedAt: isDate(saved.startedAt) ? saved.startedAt : endedAt, endedAt,
      exercises: records(saved.exercises).map((exercise, index) => ({
        ...exercise, id: text(exercise.id, `exercise-${index}`), name: text(exercise.name, "Exercise"), notes: text(exercise.notes), sets: records(exercise.sets),
      })),
    } as unknown as GymWorkoutLog;
  }) };
}

// A retained workout can skip parsing only when its exact stored bytes
// still match. Save marks alone can miss a write interrupted between keys.
const snapshotBytes = new WeakMap<GymState, string>();
export function gymSnapshotIsCurrent(state: GymState): boolean {
  const raw = snapshotBytes.get(state);
  if (!raw) return false;
  try { return profileLocalStorage().getItem(GYM_STORAGE_KEY) === raw; }
  catch { return false; }
}

// Only React readers share an immutable snapshot. Callers editing a copy
// (including reconciliation) still get a fresh object from loadGymState.
const screenSnapshots = new WeakMap<Storage, GymState>();
export function readGymScreen(): GymState {
  if (typeof window === "undefined") return defaultState();
  try {
    const storage = profileLocalStorage();
    const cached = screenSnapshots.get(storage);
    if (cached && gymSnapshotIsCurrent(cached)) return cached;
    const state = loadGymState();
    if (snapshotBytes.has(state)) screenSnapshots.set(storage, state);
    else screenSnapshots.delete(storage);
    return state;
  } catch { return defaultState(); }
}

export function loadGymState(): GymState {
  if (typeof window === "undefined") return defaultState();
  try {
    const raw = profileLocalStorage().getItem(GYM_STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed: unknown = JSON.parse(raw);
    if (!isGymState(parsed)) return defaultState();
    const state = gymStateFromSnapshot(parsed);
    snapshotBytes.set(state, raw);
    return state;
  } catch {
    return defaultState();
  }
}

/** Normalize a validated storage snapshot without reading the full history again. */
export function gymStateFromSnapshot(parsed: GymState): GymState {
  const defaults = defaultState();
  // Upgrade untouched legacy Joel defaults only. Never discard edited routines,
  // an active session, or history during a profile's first upgraded load.
  const unusedLegacyDefaults = parsed.split == null && resolvePersonalProfile(profileLocalStorage())?.id === "joel"
    && JSON.stringify(parsed.routines) === JSON.stringify(DEFAULT_ROUTINES)
    && parsed.history.length === 0 && !parsed.activeWorkout;
  return repairGymHistory({
    ...defaults,
    ...parsed,
    routines: unusedLegacyDefaults ? defaults.routines : parsed.routines,
  });
}

/** The mark of the Gym saved in this browser. */
export function gymSaveMark(): string {
  try {
    return profileLocalStorage().getItem(GYM_SAVE_MARK_KEY) ?? FIRST_GYM_SAVE_MARK;
  } catch {
    return FIRST_GYM_SAVE_MARK;
  }
}

let launchId = "";
function savesByLaunch(mark: string): Map<string, number> {
  return new Map(mark.split(",").filter(Boolean).map((part) => [part.split(":")[0], Number(part.split(":")[1])]));
}

/** The mark of this launch's next save, built on every copy in `marks`. */
export function nextGymSaveMark(...marks: string[]): string {
  launchId ||= freshId("").slice(1, 9);
  const saves = new Map<string, number>();
  for (const mark of marks) for (const [launch, count] of savesByLaunch(mark)) saves.set(launch, Math.max(count, saves.get(launch) ?? 0));
  const count = (saves.get(launchId) ?? 0) + 1;
  saves.delete(launchId);
  return [...saves, [launchId, count]].slice(-GYM_SAVE_MARK_LAUNCHES).map((entry) => entry.join(":")).join(",");
}

/** True when a copy with `mark` includes every save of the copy with `earlier`, so replacing that one loses nothing. */
export function gymSaveFollows(mark: string, earlier: string): boolean {
  const saves = savesByLaunch(mark);
  return [...savesByLaunch(earlier)].every(([launch, count]) => (saves.get(launch) ?? 0) >= count);
}

/**
 * Existing profile-local keys remain authoritative for offline UI. Never silently
 * discard a damaged snapshot: preserve its raw bytes before writing replacement
 * state so the user can recover it. False lets the UI warn on denied storage.
 * `holds` is the mark of another copy that `state` includes.
 */
/** What this page last wrote and knows to be sound. Reading a year of workouts back before every tap's save
 * is the slowest part of it, and only a copy from elsewhere can hold something unreadable. */
let lastSound: string | null = null;

export function saveGymState(state: GymState, holds?: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const storage = profileLocalStorage();
    const previous = storage.getItem(GYM_STORAGE_KEY);
    let valid = false;
    if (previous !== null && previous === lastSound) valid = true;
    else if (previous !== null) {
      let partly = false;
      try {
        const parsed = JSON.parse(previous) as unknown;
        valid = isGymState(parsed);
        partly = isGymState(parsed) && hasUnreadableParts(parsed);
      } catch { /* Keep unreadable bytes. */ }
      if (!valid || partly) {
        const backupKey = "lifeos.gym.unreadable-backup.v1";
        if (storage.getItem(backupKey) === null) storage.setItem(backupKey, previous);
        // Never overwrite the only recoverable copy if backup storage is denied.
        if (storage.getItem(backupKey) === null) return false;
      }
    }
    // The app can close between the two writes. The mark must never claim more than the saved Gym
    // holds, so it goes last, except that a new start gives up the old Gym's mark first.
    const startsOver = !valid && holds === undefined;
    if (!valid) launchId = "";
    const mark = nextGymSaveMark(valid ? gymSaveMark() : "", holds ?? "");
    if (startsOver) storage.setItem(GYM_SAVE_MARK_KEY, mark);
    const text = JSON.stringify(state);
    storage.setItem(GYM_STORAGE_KEY, text);
    snapshotBytes.set(state, text);
    lastSound = isGymState(state) && !hasUnreadableParts(state) ? text : null;
    if (!startsOver) try { storage.setItem(GYM_SAVE_MARK_KEY, mark); } catch { /* The Gym is saved; an older mark only claims less. */ }
    return true;
  } catch {
    return false;
  }
}

const GYM_UPDATED_EVENT = "lifeos:gym-updated";
/** Tells the screens under a workout what was just saved, so they needn't read it all back. */
export function announceGymSaved(state: GymState): void {
  if (snapshotBytes.has(state)) screenSnapshots.set(profileLocalStorage(), state);
  window.dispatchEvent(new CustomEvent<GymState>(GYM_UPDATED_EVENT, { detail: state }));
}
/** The Gym an event brings along, or the saved one. */
export function gymAfter(event?: Event | number): GymState {
  return event instanceof CustomEvent && event.type === GYM_UPDATED_EVENT && isGymState(event.detail) ? event.detail : readGymScreen();
}

/** Convert one weight, rounded to 0.1. Kilograms are too coarse to tell
 * neighboring tenths of a pound apart, so prefer the half unit that shows the
 * same source weight: 135 lb -> 61.2 kg -> 135 lb, never 134.9.
 */
export function convertGymWeight(value: number, source: GymUnit, target: GymUnit): number {
  if (source === target) return value;
  const factor = source === "lb" ? 0.45359237 : 2.2046226218;
  const tenth = (weight: number) => Math.round(weight * 10) / 10;
  const half = Math.round(value * factor * 2) / 2;
  return tenth(half / factor) === tenth(value) ? half : tenth(value * factor);
}

/** Convert device weights to the cloud snapshot's unit before merging.
 * Exercise cardio metrics and rep counts remain unchanged.
 */
export function gymStateInUnit(saved: GymState, unit: GymUnit): GymState {
  const state = repairGymHistory(saved);
  if (state.unit === unit) return state;
  const convertWeight = (value: number | null): number | null =>
    value === null ? null : convertGymWeight(value, state.unit, unit);
  const convertExercises = (exercises: GymWorkoutExercise[]): GymWorkoutExercise[] =>
    exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, weight: convertWeight(set.weight) })),
    }));
  const convertActive = (workout: ActiveGymWorkout): ActiveGymWorkout =>
    ({ ...workout, exercises: convertExercises(workout.exercises) });
  const convertLog = (workout: GymWorkoutLog): GymWorkoutLog =>
    ({ ...workout, exercises: convertExercises(workout.exercises) });
  return {
    ...state,
    unit,
    activeWorkout: state.activeWorkout ? convertActive(state.activeWorkout) : null,
    recoveredActiveWorkouts: state.recoveredActiveWorkouts?.map(convertActive),
    history: state.history.map(convertLog),
    bodyweight: state.bodyweight.map((entry) =>
      ({ ...entry, weight: convertWeight(entry.weight) ?? entry.weight })),
  };
}

/** Deterministic recovery IDs prevent duplication when offline merges are retried. */
function recoveryId(prefix: string, originalId: string, snapshot: unknown): string {
  const raw = JSON.stringify(snapshot);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
  return `${prefix}-${originalId}-${(hash >>> 0).toString(36)}`;
}

/** One set's values, whatever order or empty fields they were saved with. */
function setValues(set: GymSet): string {
  const filled = (value: object) => Object.entries(value).filter(([, item]) => item != null).sort(([a], [b]) => a < b ? -1 : 1);
  return JSON.stringify(filled({ type: "working", ...set, cardio: set.cardio && filled(set.cardio) }));
}

/** The session a recovery draft was split from, or the workout's own ID. */
function sessionOrigin({ id }: { id: string }): string {
  return id.replace(/^recovered-active-(.*)-[a-z0-9]+$/, "$1");
}

/** True when `saved` together already hold every logged set and note of `draft`. */
function holdsLoggedWork(saved: Array<Pick<ActiveGymWorkout, "notes" | "exercises">>, draft: ActiveGymWorkout): boolean {
  const sets = new Set(saved.flatMap(({ exercises }) => exercises.flatMap((exercise) => exercise.sets.map(setValues))));
  return (!draft.notes || saved.some(({ notes }) => notes === draft.notes)) && draft.exercises.every((exercise) => {
    const logged = exercise.sets.filter((set) => set.completed);
    return !logged.length || ((!exercise.notes || saved.some(({ exercises }) => exercises.some(({ id, notes }) => id === exercise.id && notes === exercise.notes)))
      && logged.every((set) => sets.has(setValues(set))));
  });
}

/**
 * A workout and the draft a merge kept of it share the sets both phones had. Once one of them is
 * finished, those sets are in Past workouts, so the other is logged without them. A set with other
 * values stays, because nobody can tell which one is right.
 */
export function withoutLoggedSets(log: GymWorkoutLog, history: readonly GymWorkoutLog[]): GymWorkoutLog {
  const origin = sessionOrigin(log);
  const counted = new Set(history.filter((item) => item.id !== log.id && sessionOrigin(item) === origin)
    .flatMap(({ exercises }) => exercises.flatMap(({ sets }) => sets.filter((set) => set.completed).map(setValues))));
  if (!counted.size) return log;
  return { ...log, exercises: log.exercises
    .map((exercise) => ({ ...exercise, sets: exercise.sets.filter((set) => !set.completed || !counted.has(setValues(set))) }))
    .filter((exercise, index) => exercise.sets.length || !log.exercises[index].sets.length) };
}

type GymSession = Pick<ActiveGymWorkout, "id" | "name" | "notes" | "exercises">;

/** Notes typed further on one device, or on only one. Null when they really differ. */
function joinNotes(first: string, second: string): string | null {
  if (!second || first?.includes(second)) return first;
  return !first || second.includes(first) ? second : null;
}

/**
 * Two copies of one session become one: the copy with more logged sets, plus every set and
 * exercise only the other has. `other` is the copy that lost something, when both logged the
 * same set with different values, or their names or notes differ.
 */
function joinSessions<T extends GymSession>(cloud: T, device: T): { session: T; other: T | null } {
  const [base, extra] = completedSetCount(device) > completedSetCount(cloud) ? [device, cloud] : [cloud, device];
  const notes = joinNotes(base.notes, extra.notes);
  let competing = base.name !== extra.name || notes === null;
  const exercises = base.exercises.map((exercise) => ({ ...exercise, sets: [...exercise.sets] }));
  for (const from of extra.exercises) {
    const into = exercises.find((exercise) => exercise.id === from.id);
    if (!into) {
      exercises.push({ ...from, sets: [...from.sets], supersetGroup: undefined });
      continue;
    }
    const joined = joinNotes(into.notes, from.notes);
    if (joined === null) competing = true;
    else into.notes = joined;
    for (const set of from.sets) {
      const at = into.sets.findIndex((item) => item.id === set.id);
      if (at < 0) into.sets.push(set);
      else if (set.completed && !into.sets[at].completed) into.sets[at] = set;
      else if (set.completed && setValues(set) !== setValues(into.sets[at])) competing = true;
    }
  }
  return { session: { ...base, notes: notes ?? base.notes, exercises }, other: competing ? extra : null };
}

/** A program's own routine, never edited here. */
function isPublishedRoutine(routine: GymRoutine): boolean {
  return Object.values(splits).flat().some((day) => day.id === routine.id && JSON.stringify(day) === JSON.stringify(routine));
}

/** A Gym that began empty on this device, without the routines it came with. */
export function withoutPublishedRoutines(state: GymState): GymState {
  return { ...state, routines: state.routines.filter((routine) => !isPublishedRoutine(routine)) };
}

/** Preserve divergent workouts, routine edits and unfinished sessions.
 * Copies of the same session are joined. The cloud version otherwise retains the
 * original ID and device conflicts become independently editable recovery copies
 * rather than overwriting either side.
 */
export function mergeGymStates(cloud: GymState, device: GymState): GymState {
  const remote = repairGymHistory(cloud);
  const local = gymStateInUnit(device, remote.unit);

  const history = remote.history.map((workout) => ({ ...workout }));
  const historyIds = new Set(history.map((workout) => workout.id));
  const remoteHistory = new Map(history.map((workout, index) => [workout.id, index]));
  for (const workout of local.history) {
    const index = remoteHistory.get(workout.id);
    if (index === undefined) {
      if (!historyIds.has(workout.id)) {
        history.push(workout);
        historyIds.add(workout.id);
      }
    } else if (JSON.stringify(history[index]) !== JSON.stringify(workout)) {
      const { session, other } = joinSessions(history[index], workout);
      if (!other) {
        history[index] = session;
        continue;
      }
      const id = recoveryId("recovered", workout.id, workout);
      if (!historyIds.has(id)) {
        history.push({ ...workout, id, name: `${workout.name} (device copy)` });
        historyIds.add(id);
      }
    }
  }

  const routines = remote.routines.map(cloneRoutine);
  const routineIds = new Set(routines.map((routine) => routine.id));
  const remoteRoutines = new Map(routines.map((routine) => [routine.id, routine]));
  for (const routine of local.routines) {
    const existing = remoteRoutines.get(routine.id);
    if (!existing) {
      if (!routineIds.has(routine.id)) {
        routines.push(cloneRoutine(routine));
        routineIds.add(routine.id);
      }
    } else if (JSON.stringify(existing) !== JSON.stringify(routine) && !isPublishedRoutine(routine)) {
      const id = recoveryId("recovered-routine", routine.id, routine);
      if (!routineIds.has(id)) {
        routines.push({ ...cloneRoutine(routine), id, name: `${routine.name} (device copy)` });
        routineIds.add(id);
      }
    }
  }

  // A session finished on one device can still be open on the other. Reopening
  // it under its saved ID would leave a workout that can never be finished.
  const finished = new Map(history.map((workout) => [workout.id, workout]));
  const open = [remote.activeWorkout, local.activeWorkout].filter((workout) => workout && !finished.has(workout.id)) as ActiveGymWorkout[];
  const joined = open.length === 2 && open[0].id === open[1].id ? joinSessions(open[0], open[1]) : null;
  const activeWorkout = joined?.session ?? open[0] ?? null;
  // The ordinary Gym UI can show only one active session. Preserve conflicts
  // as uncompleted, resumable drafts rather than falsely logging them finished.
  const recoveredActiveWorkouts: ActiveGymWorkout[] = [];
  const draftsById = new Map<string, ActiveGymWorkout>();
  const addDraft = (workout: ActiveGymWorkout, label = "device recovery") => {
    const existing = finished.get(workout.id) ?? draftsById.get(workout.id)
      ?? (activeWorkout?.id === workout.id ? activeWorkout : undefined);
    if (!existing) {
      recoveredActiveWorkouts.push(workout);
      draftsById.set(workout.id, workout);
    } else if (JSON.stringify(existing) !== JSON.stringify(workout)) {
      const id = recoveryId("recovered-active", workout.id, workout);
      if (!draftsById.has(id) && !finished.has(id)) {
        const recovered = { ...workout, id, name: `${workout.name} (${label})` };
        recoveredActiveWorkouts.push(recovered);
        draftsById.set(id, recovered);
      }
    }
  };
  const finishedCopies = (workout: ActiveGymWorkout) => history.filter((log) => sessionOrigin(log) === sessionOrigin(workout));
  // A saved draft that was since resumed or finished elsewhere is only stale.
  for (const workout of [...(remote.recoveredActiveWorkouts ?? []), ...(local.recoveredActiveWorkouts ?? [])]) {
    const newer = [...finishedCopies(workout), ...(activeWorkout?.id === workout.id ? [activeWorkout] : [])];
    if (!newer.length || !holdsLoggedWork(newer, workout)) addDraft(workout);
  }
  if (joined?.other) addDraft(joined.other, joined.other === open[0] ? "other copy" : undefined);
  for (const workout of [remote.activeWorkout, local.activeWorkout]) {
    if (!workout || joined || workout === activeWorkout) continue;
    const logs = finishedCopies(workout);
    if (!logs.length || !holdsLoggedWork(logs, workout)) addDraft(workout);
  }

  // A later draft of the same session can hold everything an earlier one did.
  const drafts = recoveredActiveWorkouts.filter((workout, index) => !completedSetCount(workout)
    || !recoveredActiveWorkouts.some((other, at) => at !== index && sessionOrigin(other) === sessionOrigin(workout)
      && holdsLoggedWork([other], workout) && (at < index || !holdsLoggedWork([workout], other))));

  const byId = <T extends { id: string }>(server: T[], deviceItems: T[]) => {
    const result = [...server];
    const seen = new Set(server.map((item) => item.id));
    for (const item of deviceItems) if (!seen.has(item.id)) {
      result.push(item);
      seen.add(item.id);
    }
    return result;
  };
  return {
    ...remote,
    routines,
    customExercises: byId(remote.customExercises, local.customExercises),
    bodyweight: byId(remote.bodyweight, local.bodyweight).sort((a, b) => b.date.localeCompare(a.date)),
    history: history.sort((a, b) => b.endedAt.localeCompare(a.endedAt)),
    activeWorkout,
    ...(drafts.length || remote.recoveredActiveWorkouts ? { recoveredActiveWorkouts: drafts } : {}),
  };
}

/** True when `device` holds a workout, set, weight or edited routine that `cloud` does not. */
export function addsToGym(cloud: GymState, device: GymState): boolean {
  return JSON.stringify(mergeGymStates(cloud, withoutPublishedRoutines(device))) !== JSON.stringify(mergeGymStates(cloud, cloud));
}

/** Put a Gym that this device lost back under what was logged since. The workout on screen stays open. */
export function rejoinGymStates(lost: GymState, since: GymState): GymState {
  const current = gymStateInUnit(withoutPublishedRoutines(since), lost.unit);
  const { activeWorkout: open } = current;
  const kept = lost.activeWorkout;
  return mergeGymStates(open && kept && open.id !== kept.id
    ? { ...lost, activeWorkout: open, recoveredActiveWorkouts: [...(lost.recoveredActiveWorkouts ?? []), kept] }
    : lost, current);
}

/** Reapply edits made on this device while a conflict merge was on its way.
 * The merge was built from `before`, so what changed since then is a later edit
 * of the merged session, not a competing workout that needs a recovery draft.
 */
export function mergeLateGymEdits(merged: GymState, before: GymState, current: GymState): GymState {
  const sent = gymStateInUnit(before, merged.unit).activeWorkout;
  const now = gymStateInUnit(current, merged.unit);
  const open = merged.activeWorkout;
  if (!sent || !now.activeWorkout || sent.id !== now.activeWorkout.id || sent.id !== open?.id) return mergeGymStates(merged, current);
  const activeWorkout = mergeState(sent, now.activeWorkout, open) as ActiveGymWorkout;
  const logged = (workout: ActiveGymWorkout) => new Set(workout.exercises.flatMap((exercise) =>
    exercise.sets.filter((set) => set.completed).map(setValues)));
  const [mine, result] = [logged(sent), logged(activeWorkout)];
  // The late edit changed a set this screen never showed as the cloud has it: keep both.
  if ([...logged(open)].some((set) => !mine.has(set) && !result.has(set))) return mergeGymStates(merged, current);
  return mergeGymStates({ ...merged, activeWorkout }, { ...now, activeWorkout });
}

/** Open a kept draft. The workout already open is never replaced. */
export function resumeGymDraft(state: GymState, id: string): GymState {
  const draft = state.recoveredActiveWorkouts?.find((workout) => workout.id === id);
  if (!draft || state.activeWorkout) return state;
  return { ...state, activeWorkout: draft, recoveredActiveWorkouts: state.recoveredActiveWorkouts?.filter((workout) => workout.id !== id) };
}

export function allGymExercises(state: Pick<GymState, "customExercises">): GymExerciseDefinition[] {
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

// A recovered workout can retain its sets after a custom definition is deleted.
// Prefer the current definition when available, then the saved interval data.
export function isCardioWorkoutExercise(exercise: GymWorkoutExercise, definition?: GymExerciseDefinition): boolean {
  return definition ? isCardioExerciseDefinition(definition) : exercise.sets.some((set) => Boolean(set.cardio));
}

export function createWorkoutExercise(exercise: GymExerciseDefinition, previous?: GymWorkoutExercise): GymWorkoutExercise {
  // Reuse the most recent completed set structure so a routine does not
  // ask users to tap "Add set" repeatedly every time they train.
  const sourceSets = previous?.sets.filter((set) => set.completed).slice(0, 12) ?? [];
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
  // A recent routine may be only partly logged. Find a completed performance
  // separately for each exercise, including older sessions when necessary.
  const wanted = new Set(routine.exerciseIds);
  const previousById = new Map<string, GymWorkoutExercise>();
  function include(log: GymWorkoutLog) {
    for (const item of log.exercises) {
      const id = item.exerciseId;
      if (!wanted.has(id)) continue;
      if (!item.sets.some(set => set.completed && (!routine.targets?.[id] || !set.type || set.type === "working"))) continue;
      previousById.set(id, item);
      wanted.delete(id);
    }
  }
  if (previousLog) include(previousLog);
  for (const log of state.history) {
    if (!wanted.size) break;
    if (log.routineId === routine.id && log.id !== previousLog?.id) include(log);
  }
  const exercises = routine.exerciseIds
    .map((id) => library.find((exercise) => exercise.id === id))
    .filter((exercise): exercise is GymExerciseDefinition => Boolean(exercise))
    .map((exercise) => {
      const target = routine.targets?.[exercise.id];
      const previous = previousById.get(exercise.id);
      const created = createWorkoutExercise(exercise, previous);
      if (!target) return created;
      const count = Math.max(1, Math.min(12, target.sets));
      // Prescriptions count working sets, not previous warmups/drop sets.
      // Keep only previous working-set performance as optional suggestions.
      const previousWorking = previous?.sets.filter((set) => set.completed && (!set.type || set.type === "working")) ?? [];
      const sets = Array.from({ length: count }, (_, index) =>
        createGymSet(previousWorking[index] ?? previousWorking[previousWorking.length - 1]));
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

/** Recreate the selected session, independent of subsequent routine edits. */
export function createWorkoutFromHistory(log: GymWorkoutLog): ActiveGymWorkout {
  return {
    id: freshId("workout"),
    ...(log.routineId ? { routineId: log.routineId } : {}),
    name: log.name,
    startedAt: new Date().toISOString(),
    notes: "",
    restSeconds: log.restSeconds,
    exercises: log.exercises.map((exercise) => ({
      ...exercise,
      id: freshId("exercise"),
      targetReps: exercise.targetReps ? { ...exercise.targetReps } : undefined,
      sets: exercise.sets.map((set) => ({
        ...set,
        id: freshId("set"),
        completed: false,
        cardio: set.cardio ? { ...set.cardio } : undefined,
      })),
    })),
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
    const exercise = workout.exercises.find((item) => item.exerciseId === exerciseId && item.sets.some((set) => set.completed));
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

const gymDateFormatters: Partial<Record<"short" | "long", Intl.DateTimeFormat>> = {};
export function formatGymDate(value: string, currentYear = new Date().getFullYear()): string {
  const date = new Date(value);
  const style = date.getFullYear() === currentYear ? "short" : "long";
  const formatter = gymDateFormatters[style] ??= new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", year: style === "long" ? "numeric" : undefined, timeZone: "UTC",
  });
  // Format the current local calendar day, even if the device changed time
  // zones while the PWA remained open. Cached Intl instances use fixed UTC.
  const localDay = new Date(0);
  localDay.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
  return formatter.format(localDay);
}
