"use client";

import {
  BarChart3,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Dumbbell,
  History,
  MapPin,
  Moon,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  Trophy,
  Weight,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  allGymExercises,
  completedSetCount,
  createGymSet,
  createQuickWorkout,
  createWorkoutExercise,
  createWorkoutFromRoutine,
  distanceMeters,
  exerciseRecords,
  formatGymDate,
  formatWorkoutDuration,
  latestExercisePerformance,
  loadGymState,
  saveGymState,
  workoutDurationMinutes,
  workoutVolume,
  workoutsInLastDays,
  type ActiveGymWorkout,
  type GymExerciseDefinition,
  type GymRoutine,
  type GymSet,
  type GymState,
  type GymUnit,
  type GymWorkoutExercise,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import styles from "./gym-surface.module.css";

const OPEN_GYM_EVENT = "lifeos:open-gym";
const CLOSE_GYM_EVENT = "lifeos:close-gym";
const PREFS_KEY = "lifeos.gym.native-prefs.v1";

type GymView = "workout" | "routines" | "history" | "progress";
type ExerciseTarget = { kind: "workout" } | { kind: "routine"; routineId: string };
type NativeGymPrefs = {
  restAlerts: boolean;
  keepAwake: boolean;
};

type WakeLockSentinelLike = {
  released: boolean;
  release: () => Promise<void>;
};

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
};

const TABS: Array<{ id: GymView; label: string; icon: typeof Dumbbell }> = [
  { id: "workout", label: "Workout", icon: Dumbbell },
  { id: "routines", label: "Routines", icon: RotateCcw },
  { id: "history", label: "History", icon: History },
  { id: "progress", label: "Progress", icon: BarChart3 },
];

function loadNativePrefs(): NativeGymPrefs {
  if (typeof window === "undefined") return { restAlerts: false, keepAwake: true };
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "null") as Partial<NativeGymPrefs> | null;
    return {
      restAlerts: parsed?.restAlerts === true,
      keepAwake: parsed?.keepAwake !== false,
    };
  } catch {
    return { restAlerts: false, keepAwake: true };
  }
}

function numberFromInput(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function secondsLabel(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${remainder.toString().padStart(2, "0")}`;
}

function finishLog(active: ActiveGymWorkout): GymWorkoutLog {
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

function previousRoutineLog(state: GymState, routineId: string): GymWorkoutLog | undefined {
  return state.history.find((workout) => workout.routineId === routineId);
}

function convertNumber(value: number | null, factor: number): number | null {
  if (value === null) return null;
  return Math.round(value * factor * 10) / 10;
}

function convertExercise(exercise: GymWorkoutExercise, factor: number): GymWorkoutExercise {
  return {
    ...exercise,
    sets: exercise.sets.map((set) => ({ ...set, weight: convertNumber(set.weight, factor) })),
  };
}

function previousSetLabel(history: GymWorkoutLog[], exerciseId: string, setIndex: number): string {
  const previous = latestExercisePerformance(history, exerciseId);
  const previousSet = previous?.sets[setIndex] ?? previous?.sets[previous.sets.length - 1];
  if (!previousSet || previousSet.weight === null || previousSet.reps === null) return "—";
  return `${previousSet.weight} × ${previousSet.reps}`;
}

async function showRestNotification(): Promise<void> {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification("Rest complete", {
        body: "Next set.",
        tag: "lifeos-gym-rest",
      });
      return;
    }
    new Notification("Rest complete", { body: "Next set." });
  } catch {
    // Vibration and the in-app timer still provide feedback.
  }
}

export function GymSurface() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<GymView>("workout");
  const [state, setState] = useState<GymState>(loadGymState);
  const [prefs, setPrefs] = useState<NativeGymPrefs>(loadNativePrefs);
  const [clock, setClock] = useState(() => Date.now());
  const [exerciseTarget, setExerciseTarget] = useState<ExerciseTarget | null>(null);
  const [exerciseQuery, setExerciseQuery] = useState("");
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [newRoutineName, setNewRoutineName] = useState("");
  const [bodyweightInput, setBodyweightInput] = useState("");
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [atGym, setAtGym] = useState(false);
  const [notificationStatus, setNotificationStatus] = useState<"idle" | "granted" | "denied">("idle");
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const notifiedRestEnd = useRef<number | null>(null);

  const active = state.activeWorkout;
  const library = useMemo(() => allGymExercises(state), [state]);
  const records = useMemo(() => exerciseRecords(state.history), [state.history]);
  const recentSeven = useMemo(() => workoutsInLastDays(state.history, 7), [state.history]);
  const recentThirty = useMemo(() => workoutsInLastDays(state.history, 30), [state.history]);
  const restRemaining = active?.restEndsAt ? Math.max(0, Math.ceil((active.restEndsAt - clock) / 1_000)) : 0;

  useEffect(() => {
    saveGymState(state);
  }, [state]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Preferences are non-critical if storage is unavailable.
    }
  }, [prefs]);

  useEffect(() => {
    const openGym = () => {
      setOpen(true);
      setView("workout");
    };
    const closeGym = () => setOpen(false);
    window.addEventListener(OPEN_GYM_EVENT, openGym);
    window.addEventListener(CLOSE_GYM_EVENT, closeGym);
    return () => {
      window.removeEventListener(OPEN_GYM_EVENT, openGym);
      window.removeEventListener(CLOSE_GYM_EVENT, closeGym);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.lifeosGymView = "true";
    else delete root.dataset.lifeosGymView;
    return () => {
      delete root.dataset.lifeosGymView;
    };
  }, [open]);

  useEffect(() => {
    const restEndsAt = active?.restEndsAt;
    if (!restEndsAt) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [active?.restEndsAt]);

  useEffect(() => {
    const restEndsAt = active?.restEndsAt;
    if (!restEndsAt || restEndsAt > clock || notifiedRestEnd.current === restEndsAt) return;
    notifiedRestEnd.current = restEndsAt;
    navigator.vibrate?.([140, 60, 140]);
    if (prefs.restAlerts) void showRestNotification();
  }, [active?.restEndsAt, clock, prefs.restAlerts]);

  useEffect(() => {
    const releaseWakeLock = async () => {
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      if (current && !current.released) {
        try {
          await current.release();
        } catch {
          // Browser may release it automatically when backgrounded.
        }
      }
    };

    const requestWakeLock = async () => {
      if (!open || !active || !prefs.keepAwake || document.visibilityState !== "visible") {
        await releaseWakeLock();
        return;
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      const wakeLock = (navigator as NavigatorWithWakeLock).wakeLock;
      if (!wakeLock) return;
      try {
        wakeLockRef.current = await wakeLock.request("screen");
      } catch {
        // Unsupported or blocked wake lock should never interrupt logging.
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") void requestWakeLock();
      else void releaseWakeLock();
    };

    void requestWakeLock();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void releaseWakeLock();
    };
  }, [active, open, prefs.keepAwake]);

  useEffect(() => {
    const location = state.location;
    if (!location?.autoOpen || !navigator.geolocation) return;

    const checkLocation = () => {
      if (document.visibilityState !== "visible") return;
      navigator.geolocation.getCurrentPosition((position) => {
        const distance = distanceMeters(position.coords, location);
        const nearby = distance <= location.radiusMeters;
        setAtGym(nearby);
        if (nearby) {
          setOpen(true);
          setView("workout");
        }
      }, () => undefined, {
        enableHighAccuracy: false,
        maximumAge: 5 * 60_000,
        timeout: 8_000,
      });
    };

    const timer = window.setInterval(checkLocation, 3 * 60_000);
    const initial = window.setTimeout(checkLocation, 250);
    const onVisibility = () => {
      if (document.visibilityState === "visible") checkLocation();
    };
    window.addEventListener("focus", checkLocation);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(initial);
      window.removeEventListener("focus", checkLocation);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [state.location]);

  const updateActive = (change: (workout: ActiveGymWorkout) => ActiveGymWorkout) => {
    setState((current) => current.activeWorkout
      ? { ...current, activeWorkout: change(current.activeWorkout) }
      : current);
  };

  const switchUnit = (nextUnit: GymUnit) => {
    setState((current) => {
      if (current.unit === nextUnit) return current;
      const factor = current.unit === "lb" ? 0.45359237 : 2.2046226218;
      return {
        ...current,
        unit: nextUnit,
        activeWorkout: current.activeWorkout ? {
          ...current.activeWorkout,
          exercises: current.activeWorkout.exercises.map((exercise) => convertExercise(exercise, factor)),
        } : null,
        history: current.history.map((workout) => ({
          ...workout,
          exercises: workout.exercises.map((exercise) => convertExercise(exercise, factor)),
        })),
        bodyweight: current.bodyweight.map((entry) => ({
          ...entry,
          weight: Math.round(entry.weight * factor * 10) / 10,
        })),
      };
    });
  };

  const startRoutine = (routine: GymRoutine) => {
    setState((current) => ({
      ...current,
      activeWorkout: createWorkoutFromRoutine(routine, current, previousRoutineLog(current, routine.id)),
    }));
    setView("workout");
    navigator.vibrate?.(45);
  };

  const startQuickWorkout = () => {
    setState((current) => ({ ...current, activeWorkout: createQuickWorkout() }));
    setView("workout");
    navigator.vibrate?.(45);
  };

  const discardWorkout = () => {
    if (!active || !window.confirm("Discard workout?")) return;
    setState((current) => ({ ...current, activeWorkout: null }));
  };

  const completeWorkout = () => {
    if (!active) return;
    const log = finishLog(active);
    setState((current) => ({
      ...current,
      activeWorkout: null,
      history: [log, ...current.history],
    }));
    setExpandedHistoryId(log.id);
    setView("history");
    navigator.vibrate?.([80, 50, 120]);
  };

  const updateSet = (exerciseId: string, setId: string, patch: Partial<GymSet>) => {
    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: exercise.sets.map((set) => set.id === setId ? { ...set, ...patch } : set),
      }),
    }));
  };

  const toggleSetComplete = (exerciseId: string, setId: string) => {
    updateActive((workout) => {
      let completedNow = false;
      return {
        ...workout,
        exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
          ...exercise,
          sets: exercise.sets.map((set) => {
            if (set.id !== setId) return set;
            completedNow = !set.completed;
            return { ...set, completed: completedNow };
          }),
        }),
        restEndsAt: completedNow ? Date.now() + workout.restSeconds * 1_000 : workout.restEndsAt,
      };
    });
    setClock(Date.now());
    navigator.vibrate?.(35);
  };

  const addSet = (exerciseId: string) => {
    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: [...exercise.sets, createGymSet(exercise.sets[exercise.sets.length - 1])],
      }),
    }));
  };

  const removeSet = (exerciseId: string, setId: string) => {
    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: exercise.sets.length <= 1 ? exercise.sets : exercise.sets.filter((set) => set.id !== setId),
      }),
    }));
  };

  const removeWorkoutExercise = (exerciseId: string) => {
    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.filter((exercise) => exercise.id !== exerciseId),
    }));
  };

  const openExercisePicker = (target: ExerciseTarget) => {
    setExerciseTarget(target);
    setExerciseQuery("");
  };

  const addExerciseToTarget = (definition: GymExerciseDefinition) => {
    if (!exerciseTarget) return;
    if (exerciseTarget.kind === "workout") {
      setState((current) => {
        if (!current.activeWorkout) return current;
        const previous = latestExercisePerformance(current.history, definition.id);
        return {
          ...current,
          activeWorkout: {
            ...current.activeWorkout,
            exercises: [...current.activeWorkout.exercises, createWorkoutExercise(definition, previous)],
          },
        };
      });
    } else {
      const routineId = exerciseTarget.routineId;
      setState((current) => ({
        ...current,
        routines: current.routines.map((routine) => routine.id !== routineId || routine.exerciseIds.includes(definition.id)
          ? routine
          : { ...routine, exerciseIds: [...routine.exerciseIds, definition.id] }),
      }));
    }
    setExerciseTarget(null);
  };

  const createCustomExercise = () => {
    const name = exerciseQuery.trim();
    if (!name || !exerciseTarget) return;
    const definition: GymExerciseDefinition = {
      id: `custom-${crypto.randomUUID()}`,
      name,
      muscle: "Other",
      equipment: "Other",
    };
    setState((current) => ({ ...current, customExercises: [...current.customExercises, definition] }));
    addExerciseToTarget(definition);
  };

  const addRoutine = () => {
    const name = newRoutineName.trim();
    if (!name) return;
    const routine: GymRoutine = {
      id: `routine-${crypto.randomUUID()}`,
      name,
      exerciseIds: [],
      restSeconds: 90,
    };
    setState((current) => ({ ...current, routines: [...current.routines, routine] }));
    setEditingRoutineId(routine.id);
    setNewRoutineName("");
  };

  const updateRoutine = (routineId: string, patch: Partial<GymRoutine>) => {
    setState((current) => ({
      ...current,
      routines: current.routines.map((routine) => routine.id === routineId ? { ...routine, ...patch } : routine),
    }));
  };

  const removeRoutineExercise = (routineId: string, exerciseId: string) => {
    setState((current) => ({
      ...current,
      routines: current.routines.map((routine) => routine.id === routineId
        ? { ...routine, exerciseIds: routine.exerciseIds.filter((id) => id !== exerciseId) }
        : routine),
    }));
  };

  const deleteRoutine = (routineId: string) => {
    if (!window.confirm("Delete routine?")) return;
    setState((current) => ({ ...current, routines: current.routines.filter((routine) => routine.id !== routineId) }));
    setEditingRoutineId(null);
  };

  const repeatWorkout = (log: GymWorkoutLog) => {
    const routine = log.routineId ? state.routines.find((item) => item.id === log.routineId) : undefined;
    if (routine) {
      startRoutine(routine);
      return;
    }
    const next = createQuickWorkout();
    next.name = log.name;
    next.exercises = log.exercises.map((exercise) => {
      const definition = library.find((item) => item.id === exercise.exerciseId) ?? {
        id: exercise.exerciseId,
        name: exercise.name,
        muscle: "Other",
        equipment: "Other",
      };
      return createWorkoutExercise(definition, exercise);
    });
    setState((current) => ({ ...current, activeWorkout: next }));
    setView("workout");
  };

  const deleteHistory = (id: string) => {
    if (!window.confirm("Delete workout?")) return;
    setState((current) => ({ ...current, history: current.history.filter((workout) => workout.id !== id) }));
  };

  const addBodyweight = () => {
    const weight = numberFromInput(bodyweightInput);
    if (!weight || weight <= 0) return;
    setState((current) => ({
      ...current,
      bodyweight: [
        { id: `weight-${crypto.randomUUID()}`, date: new Date().toISOString(), weight },
        ...current.bodyweight,
      ].slice(0, 120),
    }));
    setBodyweightInput("");
  };

  const requestRestAlerts = async () => {
    if (!("Notification" in window)) {
      setNotificationStatus("denied");
      return;
    }
    if (Notification.permission === "granted") {
      setPrefs((current) => ({ ...current, restAlerts: true }));
      setNotificationStatus("granted");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      const granted = permission === "granted";
      setPrefs((current) => ({ ...current, restAlerts: granted }));
      setNotificationStatus(granted ? "granted" : "denied");
    } catch {
      setNotificationStatus("denied");
    }
  };

  const setCurrentGymLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus("Location unavailable");
      return;
    }
    setLocationStatus("Locating…");
    navigator.geolocation.getCurrentPosition((position) => {
      setState((current) => ({
        ...current,
        location: {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          radiusMeters: current.location?.radiusMeters ?? 180,
          label: "My gym",
          autoOpen: true,
        },
      }));
      setAtGym(true);
      setLocationStatus("Gym saved");
    }, () => setLocationStatus("Location permission needed"), {
      enableHighAccuracy: true,
      timeout: 12_000,
      maximumAge: 30_000,
    });
  };

  const filteredExercises = useMemo(() => {
    const query = exerciseQuery.trim().toLowerCase();
    if (!query) return library;
    return library.filter((exercise) =>
      `${exercise.name} ${exercise.muscle} ${exercise.equipment}`.toLowerCase().includes(query));
  }, [exerciseQuery, library]);

  const latestWeights = state.bodyweight.slice(0, 8).reverse();
  const weightValues = latestWeights.map((entry) => entry.weight);
  const weightMin = weightValues.length ? Math.min(...weightValues) : 0;
  const weightMax = weightValues.length ? Math.max(...weightValues) : 0;
  const weightRange = Math.max(1, weightMax - weightMin);
  const latestWeight = state.bodyweight[0]?.weight;
  const thirtyDayVolume = recentThirty.reduce((total, workout) => total + workoutVolume(workout), 0);

  if (!open) return null;

  if (active) {
    return (
      <section className={styles.shell} aria-label="Active workout">
        <header className={styles.sessionTopBar}>
          <button type="button" className={styles.iconButton} onClick={() => setOpen(false)} aria-label="Close Gym"><X size={20} aria-hidden="true" /></button>
          <div className={styles.sessionTitle}>
            <input aria-label="Workout name" value={active.name} onChange={(event) => updateActive((workout) => ({ ...workout, name: event.target.value }))} />
            <span>{formatWorkoutDuration(workoutDurationMinutes(active, clock))} · {completedSetCount(active)} sets</span>
          </div>
          <button type="button" className={styles.finishTop} onClick={completeWorkout}>Finish</button>
        </header>

        <main className={styles.sessionScroll}>
          <div className={styles.sessionMeta}>
            <span><Weight size={14} aria-hidden="true" />{Math.round(workoutVolume(active)).toLocaleString()} {state.unit}</span>
            <button type="button" onClick={discardWorkout}><Trash2 size={14} aria-hidden="true" />Discard</button>
          </div>

          <div className={styles.exerciseStack}>
            {active.exercises.map((exercise, exerciseIndex) => (
              <article className={styles.exerciseCard} key={exercise.id}>
                <header className={styles.exerciseHeader}>
                  <div>
                    <span>{exerciseIndex + 1}</span>
                    <div>
                      <strong>{exercise.name}</strong>
                      <small>{library.find((item) => item.id === exercise.exerciseId)?.muscle ?? "Exercise"}</small>
                    </div>
                  </div>
                  <button type="button" onClick={() => removeWorkoutExercise(exercise.id)} aria-label={`Remove ${exercise.name}`}><MoreHorizontal size={18} aria-hidden="true" /></button>
                </header>

                <div className={styles.setHeader} aria-hidden="true">
                  <span>Set</span><span>Previous</span><span>{state.unit}</span><span>Reps</span><span />
                </div>
                <div className={styles.setList}>
                  {exercise.sets.map((set, setIndex) => (
                    <div className={styles.setRow} data-complete={set.completed} key={set.id}>
                      <button type="button" className={styles.setNumber} onClick={() => removeSet(exercise.id, set.id)} aria-label={`Remove set ${setIndex + 1}`}>{setIndex + 1}</button>
                      <span className={styles.previous}>{previousSetLabel(state.history, exercise.exerciseId, setIndex)}</span>
                      <input aria-label={`${exercise.name} set ${setIndex + 1} weight`} inputMode="decimal" value={set.weight ?? ""} placeholder="0" onChange={(event) => updateSet(exercise.id, set.id, { weight: numberFromInput(event.target.value) })} />
                      <input aria-label={`${exercise.name} set ${setIndex + 1} reps`} inputMode="numeric" value={set.reps ?? ""} placeholder="0" onChange={(event) => updateSet(exercise.id, set.id, { reps: numberFromInput(event.target.value) })} />
                      <button type="button" className={styles.completeSet} data-complete={set.completed} onClick={() => toggleSetComplete(exercise.id, set.id)} aria-label={set.completed ? "Mark incomplete" : "Complete set"}><Check size={17} aria-hidden="true" /></button>
                    </div>
                  ))}
                </div>

                <button type="button" className={styles.addSet} onClick={() => addSet(exercise.id)}><Plus size={15} aria-hidden="true" />Add set</button>
                <details className={styles.exerciseNotes}>
                  <summary>Notes</summary>
                  <textarea value={exercise.notes} placeholder="Add note" onChange={(event) => updateActive((workout) => ({
                    ...workout,
                    exercises: workout.exercises.map((item) => item.id === exercise.id ? { ...item, notes: event.target.value } : item),
                  }))} />
                </details>
              </article>
            ))}
          </div>

          <button type="button" className={styles.addExercise} onClick={() => openExercisePicker({ kind: "workout" })}><Plus size={18} aria-hidden="true" />Add exercise</button>

          <label className={styles.workoutNotes}>
            <span>Workout notes</span>
            <textarea value={active.notes} placeholder="Add note" onChange={(event) => updateActive((workout) => ({ ...workout, notes: event.target.value }))} />
          </label>
        </main>

        {active.restEndsAt && (
          <aside className={styles.restDock} data-done={restRemaining === 0}>
            <div><Clock3 size={16} aria-hidden="true" /><strong>{restRemaining > 0 ? secondsLabel(restRemaining) : "Ready"}</strong></div>
            <button type="button" onClick={() => updateActive((workout) => ({ ...workout, restEndsAt: Math.max(Date.now(), (workout.restEndsAt ?? Date.now()) - 15_000) }))}>−15</button>
            <button type="button" onClick={() => updateActive((workout) => ({ ...workout, restEndsAt: undefined }))}>Skip</button>
            <button type="button" onClick={() => updateActive((workout) => ({ ...workout, restEndsAt: (workout.restEndsAt ?? Date.now()) + 15_000 }))}>+15</button>
          </aside>
        )}

        {exerciseTarget && renderExercisePicker()}
      </section>
    );
  }

  function renderExercisePicker() {
    if (!exerciseTarget) return null;
    return (
      <div className={styles.pickerBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setExerciseTarget(null); }}>
        <section className={styles.picker} role="dialog" aria-modal="true" aria-label="Exercise library">
          <header>
            <strong>Add exercise</strong>
            <button type="button" onClick={() => setExerciseTarget(null)} aria-label="Close"><X size={20} aria-hidden="true" /></button>
          </header>
          <label className={styles.search}><Search size={17} aria-hidden="true" /><input autoFocus value={exerciseQuery} placeholder="Search exercises" onChange={(event) => setExerciseQuery(event.target.value)} /></label>
          <div className={styles.exerciseLibrary}>
            {filteredExercises.map((exercise) => (
              <button type="button" key={exercise.id} onClick={() => addExerciseToTarget(exercise)}>
                <span><strong>{exercise.name}</strong><small>{exercise.muscle} · {exercise.equipment}</small></span>
                <Plus size={17} aria-hidden="true" />
              </button>
            ))}
            {exerciseQuery.trim() && !library.some((exercise) => exercise.name.toLowerCase() === exerciseQuery.trim().toLowerCase()) && (
              <button type="button" className={styles.createExercise} onClick={createCustomExercise}>
                <span><strong>Create “{exerciseQuery.trim()}”</strong><small>Custom exercise</small></span>
                <Plus size={17} aria-hidden="true" />
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  return (
    <section className={styles.shell} aria-label="Gym">
      <header className={styles.topBar}>
        <div>
          <h1>{view === "workout" ? "Gym" : TABS.find((tab) => tab.id === view)?.label}</h1>
          {view === "workout" && atGym && <span className={styles.atGym}><MapPin size={11} aria-hidden="true" />At gym</span>}
        </div>
        <button type="button" className={styles.iconButton} onClick={() => setOpen(false)} aria-label="Close Gym"><X size={20} aria-hidden="true" /></button>
      </header>

      <main className={styles.mainScroll}>
        {view === "workout" && (
          <div className={styles.screen}>
            <button type="button" className={styles.quickWorkout} onClick={startQuickWorkout}>
              <span className={styles.bigIcon}><Plus size={22} aria-hidden="true" /></span>
              <span><strong>Quick workout</strong><small>Start empty</small></span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>

            <section className={styles.nativeSection}>
              <div className={styles.sectionTitle}><strong>Routines</strong><button type="button" onClick={() => setView("routines")}>Edit</button></div>
              <div className={styles.nativeList}>
                {state.routines.map((routine) => (
                  <button type="button" className={styles.nativeRow} key={routine.id} onClick={() => startRoutine(routine)}>
                    <span className={styles.rowIcon}><Dumbbell size={18} aria-hidden="true" /></span>
                    <span className={styles.rowCopy}><strong>{routine.name}</strong><small>{routine.exerciseIds.length} exercises · {routine.restSeconds}s rest</small></span>
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                ))}
              </div>
            </section>

            {state.history[0] && (
              <section className={styles.nativeSection}>
                <div className={styles.sectionTitle}><strong>Last workout</strong><button type="button" onClick={() => setView("history")}>History</button></div>
                <button type="button" className={styles.lastWorkout} onClick={() => repeatWorkout(state.history[0])}>
                  <span><strong>{state.history[0].name}</strong><small>{formatGymDate(state.history[0].endedAt)} · {completedSetCount(state.history[0])} sets · {formatWorkoutDuration(workoutDurationMinutes(state.history[0]))}</small></span>
                  <span>Repeat <RotateCcw size={14} aria-hidden="true" /></span>
                </button>
              </section>
            )}

            <div className={styles.miniStats}>
              <div><strong>{recentSeven.length}</strong><span>This week</span></div>
              <div><strong>{state.history.length}</strong><span>Workouts</span></div>
              <div><strong>{records.length}</strong><span>PR lifts</span></div>
            </div>
          </div>
        )}

        {view === "routines" && (
          <div className={styles.screen}>
            <div className={styles.createRoutineRow}>
              <input value={newRoutineName} placeholder="New routine" aria-label="New routine" onChange={(event) => setNewRoutineName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addRoutine(); }} />
              <button type="button" onClick={addRoutine}><Plus size={18} aria-hidden="true" /></button>
            </div>

            <div className={styles.routineList}>
              {state.routines.map((routine) => {
                const editing = editingRoutineId === routine.id;
                const routineExercises = routine.exerciseIds
                  .map((id) => library.find((exercise) => exercise.id === id))
                  .filter((exercise): exercise is GymExerciseDefinition => Boolean(exercise));
                return (
                  <article className={styles.routineCard} key={routine.id}>
                    <button type="button" className={styles.routineSummary} onClick={() => setEditingRoutineId(editing ? null : routine.id)}>
                      <span><strong>{routine.name}</strong><small>{routine.exerciseIds.length} exercises · {routine.restSeconds}s</small></span>
                      <ChevronDown size={18} data-open={editing} aria-hidden="true" />
                    </button>
                    <div className={styles.routineActions}>
                      <button type="button" onClick={() => startRoutine(routine)}><Dumbbell size={15} aria-hidden="true" />Start</button>
                      <button type="button" onClick={() => setEditingRoutineId(editing ? null : routine.id)}><Settings2 size={15} aria-hidden="true" />Edit</button>
                    </div>
                    {editing && (
                      <div className={styles.routineEditor}>
                        <label><span>Name</span><input value={routine.name} onChange={(event) => updateRoutine(routine.id, { name: event.target.value })} /></label>
                        <label><span>Rest</span><select value={routine.restSeconds} onChange={(event) => updateRoutine(routine.id, { restSeconds: Number(event.target.value) })}><option value={60}>1:00</option><option value={90}>1:30</option><option value={120}>2:00</option><option value={180}>3:00</option></select></label>
                        <div className={styles.routineExercises}>
                          {routineExercises.map((exercise) => (
                            <div key={exercise.id}><strong>{exercise.name}</strong><button type="button" onClick={() => removeRoutineExercise(routine.id, exercise.id)} aria-label={`Remove ${exercise.name}`}><X size={15} aria-hidden="true" /></button></div>
                          ))}
                        </div>
                        <button type="button" className={styles.addRoutineExercise} onClick={() => openExercisePicker({ kind: "routine", routineId: routine.id })}><Plus size={16} aria-hidden="true" />Add exercise</button>
                        <button type="button" className={styles.deleteAction} onClick={() => deleteRoutine(routine.id)}><Trash2 size={15} aria-hidden="true" />Delete routine</button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {view === "history" && (
          <div className={styles.screen}>
            {state.history.length === 0 ? (
              <div className={styles.emptyState}><History size={25} aria-hidden="true" /><strong>No workouts yet</strong></div>
            ) : (
              <div className={styles.historyList}>
                {state.history.map((workout) => {
                  const expanded = expandedHistoryId === workout.id;
                  return (
                    <article className={styles.historyCard} key={workout.id}>
                      <button type="button" className={styles.historySummary} onClick={() => setExpandedHistoryId(expanded ? null : workout.id)}>
                        <span><small>{formatGymDate(workout.endedAt)}</small><strong>{workout.name}</strong><em>{completedSetCount(workout)} sets · {formatWorkoutDuration(workoutDurationMinutes(workout))} · {Math.round(workoutVolume(workout)).toLocaleString()} {state.unit}</em></span>
                        <ChevronDown size={18} data-open={expanded} aria-hidden="true" />
                      </button>
                      {expanded && (
                        <div className={styles.historyDetails}>
                          {workout.exercises.map((exercise) => (
                            <div key={exercise.id}><strong>{exercise.name}</strong><span>{exercise.sets.filter((set) => set.completed).map((set) => `${set.weight ?? 0} × ${set.reps ?? 0}`).join(" · ") || "—"}</span></div>
                          ))}
                          <div className={styles.historyActions}>
                            <button type="button" onClick={() => repeatWorkout(workout)}><RotateCcw size={15} aria-hidden="true" />Repeat</button>
                            <button type="button" onClick={() => deleteHistory(workout.id)}><Trash2 size={15} aria-hidden="true" />Delete</button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === "progress" && (
          <div className={styles.screen}>
            <div className={styles.progressCards}>
              <div><strong>{recentSeven.length}</strong><span>7 days</span></div>
              <div><strong>{Math.round(thirtyDayVolume).toLocaleString()}</strong><span>30d volume</span></div>
              <div><strong>{records.length}</strong><span>PR lifts</span></div>
              <div><strong>{latestWeight ? `${latestWeight}` : "—"}</strong><span>Bodyweight {state.unit}</span></div>
            </div>

            <section className={styles.nativeSection}>
              <div className={styles.sectionTitle}><strong>Bodyweight</strong><div className={styles.unitSwitch}><button type="button" data-active={state.unit === "lb"} onClick={() => switchUnit("lb")}>lb</button><button type="button" data-active={state.unit === "kg"} onClick={() => switchUnit("kg")}>kg</button></div></div>
              <div className={styles.weightEntry}><input inputMode="decimal" value={bodyweightInput} placeholder={`Weight (${state.unit})`} aria-label={`Weight in ${state.unit}`} onChange={(event) => setBodyweightInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addBodyweight(); }} /><button type="button" onClick={addBodyweight}>Log</button></div>
              {latestWeights.length > 0 && (
                <div className={styles.weightChart} aria-label="Bodyweight trend">
                  {latestWeights.map((entry) => {
                    const height = 28 + ((entry.weight - weightMin) / weightRange) * 50;
                    return <div key={entry.id}><span style={{ height: `${height}px` }} /><small>{new Date(entry.date).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })}</small></div>;
                  })}
                </div>
              )}
            </section>

            <section className={styles.nativeSection}>
              <div className={styles.sectionTitle}><strong>Personal records</strong><Trophy size={18} aria-hidden="true" /></div>
              <div className={styles.prList}>
                {records.length === 0 ? <div className={styles.emptyInline}>No PRs yet</div> : records.slice(0, 12).map((record) => (
                  <div key={record.exerciseId}><span><strong>{record.name}</strong><small>{formatGymDate(record.lastPerformedAt)}</small></span><em>{record.heaviestWeight || "—"} {state.unit}</em></div>
                ))}
              </div>
            </section>

            <section className={styles.nativeSection}>
              <div className={styles.sectionTitle}><strong>Gym settings</strong></div>
              <div className={styles.settingsList}>
                <button type="button" onClick={() => prefs.restAlerts ? setPrefs((current) => ({ ...current, restAlerts: false })) : void requestRestAlerts()}>
                  <span className={styles.rowIcon}>{prefs.restAlerts ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}</span>
                  <span className={styles.rowCopy}><strong>Rest alerts</strong><small>{notificationStatus === "denied" ? "Permission unavailable" : prefs.restAlerts ? "On" : "Off"}</small></span>
                  <span className={styles.switch} data-on={prefs.restAlerts}><i /></span>
                </button>
                <button type="button" onClick={() => setPrefs((current) => ({ ...current, keepAwake: !current.keepAwake }))}>
                  <span className={styles.rowIcon}><Moon size={18} aria-hidden="true" /></span>
                  <span className={styles.rowCopy}><strong>Keep screen awake</strong><small>{prefs.keepAwake ? "During workouts" : "Off"}</small></span>
                  <span className={styles.switch} data-on={prefs.keepAwake}><i /></span>
                </button>
                <button type="button" onClick={setCurrentGymLocation}>
                  <span className={styles.rowIcon}><MapPin size={18} aria-hidden="true" /></span>
                  <span className={styles.rowCopy}><strong>Gym location</strong><small>{locationStatus ?? (state.location ? "Saved" : "Not set")}</small></span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
                {state.location && (
                  <label className={styles.settingSelect}>
                    <span>Auto-open radius</span>
                    <select value={state.location.radiusMeters} onChange={(event) => setState((current) => current.location ? { ...current, location: { ...current.location, radiusMeters: Number(event.target.value) } } : current)}><option value={100}>100 m</option><option value={180}>180 m</option><option value={250}>250 m</option><option value={400}>400 m</option></select>
                  </label>
                )}
              </div>
            </section>
          </div>
        )}
      </main>

      <nav className={styles.bottomTabs} aria-label="Gym navigation">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button type="button" key={tab.id} data-active={view === tab.id} onClick={() => setView(tab.id)}>
              <Icon size={20} strokeWidth={view === tab.id ? 2.2 : 1.8} aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {exerciseTarget && renderExercisePicker()}
    </section>
  );
}
