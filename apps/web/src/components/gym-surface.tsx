"use client";
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock3,
  Dumbbell,
  Link2,
  MapPin,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  Unlink,
  Weight,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  allGymExercises,
  completedSetCount,
  createGymSet,
  createQuickWorkout,
  createWorkoutExercise,
  createWorkoutFromRoutine,
  distanceMeters,
  exerciseRecords,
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
  type GymSetType,
  type GymState,
  type GymUnit,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import { loadNativeGymPrefs, saveNativeGymPrefs, type NativeGymPrefs } from "@/lib/gym/gym-native-preferences";
import { GYM_TABS, GymDashboardViews, type GymView } from "@/components/gym-dashboard-views";
import {
  convertExercise,
  finishLog,
  numberFromInput,
  plateBreakdown,
  previousRoutineLog,
  previousSetLabel,
  roundWeight,
  secondsLabel,
  setBadge,
  setType,
  setTypeName,
} from "@/lib/gym/gym-surface-helpers";
import styles from "./gym-surface.module.css";

const OPEN_GYM_EVENT = "lifeos:open-gym";
const CLOSE_GYM_EVENT = "lifeos:close-gym";
const GYM_UPDATED_EVENT = "lifeos:gym-updated";
const GYM_COMPLETED_EVENT = "lifeos:gym-workout-completed";
type ExerciseTarget = { kind: "workout" } | { kind: "routine"; routineId: string };
type FocusedSet = { exerciseId: string; setId: string; setIndex: number };
type PlateCalcState = { exerciseId: string; setId: string; target: number; bar: number };
type SwipeState = {
  pointerId: number;
  exerciseId: string;
  setId: string;
  setIndex: number;
  startX: number;
  startY: number;
  active: boolean;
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

const SET_TYPES: GymSetType[] = ["working", "warmup", "drop", "failure"];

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

type GymSurfaceProps = {
  locationSettingsEnabled?: boolean;
  locationAutoOpenEnabled?: boolean;
};

export function GymSurface({
  locationSettingsEnabled = true,
  locationAutoOpenEnabled = true,
}: GymSurfaceProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<GymView>("workout");
  const [state, setState] = useState<GymState>(loadGymState);
  const [prefs, setPrefs] = useState<NativeGymPrefs>(loadNativeGymPrefs);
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
  const [focusedSet, setFocusedSet] = useState<FocusedSet | null>(null);
  const [exerciseMenuId, setExerciseMenuId] = useState<string | null>(null);
  const [plateCalc, setPlateCalc] = useState<PlateCalcState | null>(null);
  const [prToast, setPrToast] = useState<string | null>(null);
  const [swipeOffsets, setSwipeOffsets] = useState<Record<string, number>>({});
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const notifiedRestEnd = useRef<number | null>(null);
  const swipeRef = useRef<SwipeState | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const active = state.activeWorkout;
  const library = useMemo(() => allGymExercises(state), [state]);
  const records = useMemo(() => exerciseRecords(state.history), [state.history]);
  const recentSeven = useMemo(() => workoutsInLastDays(state.history, 7), [state.history]);
  const recentThirty = useMemo(() => workoutsInLastDays(state.history, 30), [state.history]);
  const restRemaining = active?.restEndsAt ? Math.max(0, Math.ceil((active.restEndsAt - clock) / 1_000)) : 0;
  const weightStep = state.unit === "lb" ? 5 : 2.5;

  useEffect(() => {
    saveGymState(state);
    window.dispatchEvent(new Event(GYM_UPDATED_EVENT));
  }, [state]);

  useEffect(() => {
    saveNativeGymPrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (!prToast) return;
    const timer = window.setTimeout(() => setPrToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [prToast]);

  useEffect(() => {
    const openGym = (event: Event) => {
      const nextState = loadGymState();
      const routineId = (event as CustomEvent<{ routineId?: string }>).detail?.routineId;
      const requestedRoutine = routineId
        ? nextState.routines.find((routine) => routine.id === routineId)
        : undefined;
      if (requestedRoutine && !nextState.activeWorkout) {
        nextState.activeWorkout = createWorkoutFromRoutine(
          requestedRoutine,
          nextState,
          previousRoutineLog(nextState, requestedRoutine.id),
        );
      }
      setState(nextState);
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
    if (!locationAutoOpenEnabled || !location?.autoOpen || !navigator.geolocation) return;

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
  }, [locationAutoOpenEnabled, state.location]);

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
    window.dispatchEvent(new Event(GYM_COMPLETED_EVENT));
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

  const historicalPr = (exerciseId: string, weight: number | null, reps: number | null, type: GymSetType): string | null => {
    if (type === "warmup" || weight === null || reps === null) return null;
    let bestWeight = 0;
    let bestVolume = 0;
    for (const workout of state.history) {
      const exercise = workout.exercises.find((item) => item.exerciseId === exerciseId);
      if (!exercise) continue;
      for (const set of exercise.sets) {
        if (!set.completed || setType(set) === "warmup") continue;
        const oldWeight = set.weight ?? 0;
        const oldReps = set.reps ?? 0;
        bestWeight = Math.max(bestWeight, oldWeight);
        bestVolume = Math.max(bestVolume, oldWeight * oldReps);
      }
    }
    if (bestWeight <= 0) return null;
    if (weight > bestWeight) return `Weight PR · ${weight} ${state.unit} × ${reps}`;
    if (weight * reps > bestVolume) return `Set PR · ${weight} ${state.unit} × ${reps}`;
    return null;
  };

  const completeSet = (exerciseId: string, setId: string, setIndex: number) => {
    if (!active) return;
    const exerciseIndex = active.exercises.findIndex((item) => item.id === exerciseId);
    const exercise = active.exercises[exerciseIndex];
    const currentSet = exercise?.sets.find((set) => set.id === setId);
    if (!exercise || !currentSet) return;

    if (currentSet.completed) {
      updateSet(exerciseId, setId, { completed: false });
      navigator.vibrate?.(25);
      return;
    }

    const previous = previousSet(state.history, exercise.exerciseId, setIndex);
    const resolvedWeight = currentSet.weight ?? previous?.weight ?? null;
    const resolvedReps = currentSet.reps ?? previous?.reps ?? null;
    const group = exercise.supersetGroup;
    const hasLaterSupersetExercise = Boolean(group && active.exercises.slice(exerciseIndex + 1).some((item) => item.supersetGroup === group));
    const message = historicalPr(exercise.exerciseId, resolvedWeight, resolvedReps, setType(currentSet));

    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.map((item) => item.id !== exerciseId ? item : {
        ...item,
        sets: item.sets.map((set) => set.id === setId ? {
          ...set,
          weight: resolvedWeight,
          reps: resolvedReps,
          completed: true,
        } : set),
      }),
      restEndsAt: hasLaterSupersetExercise ? workout.restEndsAt : Date.now() + workout.restSeconds * 1_000,
    }));
    setClock((current) => current + 1);
    if (message) setPrToast(message);
    navigator.vibrate?.(message ? [45, 35, 75] : 35);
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

  const cycleSetType = (exerciseId: string, setId: string) => {
    const exercise = active?.exercises.find((item) => item.id === exerciseId);
    const current = exercise?.sets.find((set) => set.id === setId);
    if (!current) return;
    const index = SET_TYPES.indexOf(setType(current));
    const next = SET_TYPES[(index + 1) % SET_TYPES.length];
    updateSet(exerciseId, setId, { type: next });
    navigator.vibrate?.(20);
  };

  const adjustWeight = (exerciseId: string, setId: string, delta: number) => {
    const exercise = active?.exercises.find((item) => item.id === exerciseId);
    const current = exercise?.sets.find((set) => set.id === setId);
    if (!current) return;
    updateSet(exerciseId, setId, { weight: roundWeight((current.weight ?? 0) + delta) });
    navigator.vibrate?.(12);
  };

  const fillPrevious = (exerciseId: string, setId: string, setIndex: number) => {
    const exercise = active?.exercises.find((item) => item.id === exerciseId);
    if (!exercise) return;
    const previous = previousSet(state.history, exercise.exerciseId, setIndex);
    if (!previous) return;
    updateSet(exerciseId, setId, { weight: previous.weight, reps: previous.reps });
    window.setTimeout(() => inputRefs.current[`${setId}-reps`]?.focus(), 0);
    navigator.vibrate?.(20);
  };

  const removeWorkoutExercise = (exerciseId: string) => {
    updateActive((workout) => {
      const removed = workout.exercises.find((exercise) => exercise.id === exerciseId);
      const group = removed?.supersetGroup;
      return {
        ...workout,
        exercises: workout.exercises
          .filter((exercise) => exercise.id !== exerciseId)
          .map((exercise) => group && exercise.supersetGroup === group ? { ...exercise, supersetGroup: undefined } : exercise),
      };
    });
    setExerciseMenuId(null);
  };

  const moveExercise = (exerciseId: string, direction: -1 | 1) => {
    updateActive((workout) => {
      const index = workout.exercises.findIndex((exercise) => exercise.id === exerciseId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= workout.exercises.length) return workout;
      const exercises = [...workout.exercises];
      [exercises[index], exercises[nextIndex]] = [exercises[nextIndex], exercises[index]];
      return { ...workout, exercises };
    });
    navigator.vibrate?.(20);
  };

  const toggleSupersetWithNext = (exerciseId: string) => {
    updateActive((workout) => {
      const index = workout.exercises.findIndex((exercise) => exercise.id === exerciseId);
      if (index < 0) return workout;
      const current = workout.exercises[index];
      const next = workout.exercises[index + 1];
      if (current.supersetGroup) {
        const group = current.supersetGroup;
        return {
          ...workout,
          exercises: workout.exercises.map((exercise) => exercise.supersetGroup === group ? { ...exercise, supersetGroup: undefined } : exercise),
        };
      }
      if (!next) return workout;
      const groupsToClear = new Set([current.supersetGroup, next.supersetGroup].filter((value): value is string => Boolean(value)));
      const group = `superset-${crypto.randomUUID()}`;
      return {
        ...workout,
        exercises: workout.exercises.map((exercise, exerciseIndex) => {
          if (exerciseIndex === index || exerciseIndex === index + 1) return { ...exercise, supersetGroup: group };
          if (exercise.supersetGroup && groupsToClear.has(exercise.supersetGroup)) return { ...exercise, supersetGroup: undefined };
          return exercise;
        }),
      };
    });
    setExerciseMenuId(null);
    navigator.vibrate?.(30);
  };

  const supersetLabel = (group: string | undefined): string | null => {
    if (!group || !active) return null;
    const groups = [...new Set(active.exercises.map((exercise) => exercise.supersetGroup).filter((value): value is string => Boolean(value)))];
    const index = groups.indexOf(group);
    return index >= 0 ? `Superset ${String.fromCharCode(65 + index)}` : "Superset";
  };

  const openPlateCalculator = (exerciseId: string, setId: string) => {
    const exercise = active?.exercises.find((item) => item.id === exerciseId);
    const set = exercise?.sets.find((item) => item.id === setId);
    const target = set?.weight ?? (state.unit === "lb" ? 135 : 60);
    setPlateCalc({
      exerciseId,
      setId,
      target,
      bar: state.unit === "lb" ? 45 : 20,
    });
    setExerciseMenuId(null);
  };

  const openPlateForExercise = (exerciseId: string) => {
    const exercise = active?.exercises.find((item) => item.id === exerciseId);
    const set = exercise?.sets.find((item) => !item.completed) ?? exercise?.sets[0];
    if (set) openPlateCalculator(exerciseId, set.id);
  };

  const onSetPointerDown = (event: ReactPointerEvent<HTMLDivElement>, exerciseId: string, setId: string, setIndex: number) => {
    const target = event.target as Element;
    if (target.closest("input, button, textarea, select")) return;
    swipeRef.current = {
      pointerId: event.pointerId,
      exerciseId,
      setId,
      setIndex,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onSetPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    const dx = event.clientX - swipe.startX;
    const dy = event.clientY - swipe.startY;
    if (!swipe.active && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) swipe.active = true;
    if (!swipe.active) return;
    const offset = Math.max(-92, Math.min(92, dx));
    setSwipeOffsets((current) => ({ ...current, [swipe.setId]: offset }));
  };

  const finishSetSwipe = (event: ReactPointerEvent<HTMLDivElement>) => {
    const swipe = swipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    const offset = swipeOffsets[swipe.setId] ?? 0;
    swipeRef.current = null;
    if (offset > 62) completeSet(swipe.exerciseId, swipe.setId, swipe.setIndex);
    if (offset < -62) removeSet(swipe.exerciseId, swipe.setId);
    setSwipeOffsets((current) => ({ ...current, [swipe.setId]: 0 }));
  };

  const onSetInputKey = (event: ReactKeyboardEvent<HTMLInputElement>, exerciseId: string, setId: string, setIndex: number, field: "weight" | "reps", lastSet: boolean) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (field === "weight") {
      inputRefs.current[`${setId}-reps`]?.focus();
      return;
    }
    completeSet(exerciseId, setId, setIndex);
    const exercise = active?.exercises.find((item) => item.id === exerciseId);
    const next = exercise?.sets[setIndex + 1];
    if (next) window.setTimeout(() => inputRefs.current[`${next.id}-weight`]?.focus(), 0);
    else if (lastSet) event.currentTarget.blur();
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

  const renderExercisePicker = () => {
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
  };

  const renderExerciseMenu = () => {
    if (!active || !exerciseMenuId) return null;
    const index = active.exercises.findIndex((exercise) => exercise.id === exerciseMenuId);
    const exercise = active.exercises[index];
    if (!exercise) return null;
    return (
      <div className={styles.actionBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setExerciseMenuId(null); }}>
        <section className={styles.actionSheet} role="dialog" aria-modal="true" aria-label={`${exercise.name} actions`}>
          <div className={styles.actionTitle}><strong>{exercise.name}</strong><button type="button" onClick={() => setExerciseMenuId(null)} aria-label="Close"><X size={19} /></button></div>
          <div className={styles.actionList}>
            <button type="button" disabled={index === 0} onClick={() => moveExercise(exercise.id, -1)}><ChevronUp size={18} /><span>Move up</span></button>
            <button type="button" disabled={index === active.exercises.length - 1} onClick={() => moveExercise(exercise.id, 1)}><ChevronDown size={18} /><span>Move down</span></button>
            <button type="button" disabled={!exercise.supersetGroup && index === active.exercises.length - 1} onClick={() => toggleSupersetWithNext(exercise.id)}>
              {exercise.supersetGroup ? <Unlink size={18} /> : <Link2 size={18} />}
              <span>{exercise.supersetGroup ? "Remove superset" : "Superset with next"}</span>
            </button>
            <button type="button" onClick={() => openPlateForExercise(exercise.id)}><Calculator size={18} /><span>Plate calculator</span></button>
            <button type="button" className={styles.destructiveAction} onClick={() => removeWorkoutExercise(exercise.id)}><Trash2 size={18} /><span>Remove exercise</span></button>
          </div>
        </section>
      </div>
    );
  };

  const renderPlateCalculator = () => {
    if (!plateCalc) return null;
    const breakdown = plateBreakdown(plateCalc.target, plateCalc.bar, state.unit);
    return (
      <div className={styles.actionBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setPlateCalc(null); }}>
        <section className={styles.plateSheet} role="dialog" aria-modal="true" aria-label="Plate calculator">
          <div className={styles.actionTitle}><strong>Plates</strong><button type="button" onClick={() => setPlateCalc(null)} aria-label="Close"><X size={19} /></button></div>
          <div className={styles.plateFields}>
            <label><span>Total</span><input inputMode="decimal" value={plateCalc.target} onChange={(event) => setPlateCalc((current) => current ? { ...current, target: numberFromInput(event.target.value) ?? 0 } : current)} /></label>
            <label><span>Bar</span><input inputMode="decimal" value={plateCalc.bar} onChange={(event) => setPlateCalc((current) => current ? { ...current, bar: numberFromInput(event.target.value) ?? 0 } : current)} /></label>
          </div>
          <div className={styles.plateResult}>
            <span>Per side</span>
            <div>{breakdown.plates.length === 0 ? <strong>No plates</strong> : breakdown.plates.map((plate) => <strong key={plate.weight}>{plate.count}×{plate.weight}</strong>)}</div>
            {breakdown.remainder > 0 && <small>+ {breakdown.remainder} {state.unit} per side unmatched</small>}
          </div>
          <button type="button" className={styles.useWeight} onClick={() => {
            updateSet(plateCalc.exerciseId, plateCalc.setId, { weight: roundWeight(plateCalc.target) });
            setPlateCalc(null);
          }}>Use {roundWeight(plateCalc.target)} {state.unit}</button>
        </section>
      </div>
    );
  };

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

        <main className={styles.sessionScroll} data-resting={Boolean(active.restEndsAt)}>
          <div className={styles.sessionMeta}>
            <span><Weight size={14} aria-hidden="true" />{Math.round(workoutVolume(active)).toLocaleString()} {state.unit}</span>
            <span className={styles.swipeHint}>Swipe set → done · ← delete</span>
            <button type="button" onClick={discardWorkout}><Trash2 size={14} aria-hidden="true" />Discard</button>
          </div>

          <div className={styles.exerciseStack}>
            {active.exercises.map((exercise, exerciseIndex) => {
              const groupLabel = supersetLabel(exercise.supersetGroup);
              return (
                <article className={styles.exerciseCard} data-superset={Boolean(exercise.supersetGroup)} key={exercise.id}>
                  {groupLabel && <div className={styles.supersetTag}><Link2 size={12} />{groupLabel}</div>}
                  <header className={styles.exerciseHeader}>
                    <div>
                      <span>{exerciseIndex + 1}</span>
                      <div>
                        <strong>{exercise.name}</strong>
                        <small>{library.find((item) => item.id === exercise.exerciseId)?.muscle ?? "Exercise"}</small>
                      </div>
                    </div>
                    <button type="button" onClick={() => setExerciseMenuId(exercise.id)} aria-label={`${exercise.name} actions`}><MoreHorizontal size={18} aria-hidden="true" /></button>
                  </header>

                  <div className={styles.setHeader} aria-hidden="true">
                    <span>Set</span><span>Previous</span><span>{state.unit}</span><span>Reps</span><span />
                  </div>
                  <div className={styles.setList}>
                    {exercise.sets.map((set, setIndex) => {
                      const offset = swipeOffsets[set.id] ?? 0;
                      const isFocused = focusedSet?.setId === set.id;
                      return (
                        <div className={styles.setShell} key={set.id} data-complete={set.completed} data-set-type={setType(set)}>
                          <div className={styles.swipeBehind} aria-hidden="true"><span><Check size={15} />Done</span><span><Trash2 size={15} />Delete</span></div>
                          <div
                            className={styles.setRow}
                            data-complete={set.completed}
                            style={{ transform: `translate3d(${offset}px, 0, 0)` }}
                            onPointerDown={(event) => onSetPointerDown(event, exercise.id, set.id, setIndex)}
                            onPointerMove={onSetPointerMove}
                            onPointerUp={finishSetSwipe}
                            onPointerCancel={finishSetSwipe}
                          >
                            <button type="button" className={styles.setNumber} data-set-type={setType(set)} title={setTypeName(setType(set))} onClick={() => cycleSetType(exercise.id, set.id)} aria-label={`${setTypeName(setType(set))}. Tap to change type`}>{setBadge(set, setIndex)}</button>
                            <button type="button" className={styles.previous} onClick={() => fillPrevious(exercise.id, set.id, setIndex)} aria-label="Copy previous set">{previousSetLabel(state.history, exercise.exerciseId, setIndex)}</button>
                            <input
                              ref={(node) => { inputRefs.current[`${set.id}-weight`] = node; }}
                              aria-label={`${exercise.name} set ${setIndex + 1} weight`}
                              inputMode="decimal"
                              enterKeyHint="next"
                              value={set.weight ?? ""}
                              placeholder="0"
                              onFocus={(event) => { setFocusedSet({ exerciseId: exercise.id, setId: set.id, setIndex }); event.currentTarget.select(); }}
                              onChange={(event) => updateSet(exercise.id, set.id, { weight: numberFromInput(event.target.value) })}
                              onKeyDown={(event) => onSetInputKey(event, exercise.id, set.id, setIndex, "weight", setIndex === exercise.sets.length - 1)}
                            />
                            <input
                              ref={(node) => { inputRefs.current[`${set.id}-reps`] = node; }}
                              aria-label={`${exercise.name} set ${setIndex + 1} reps`}
                              inputMode="numeric"
                              enterKeyHint={setIndex < exercise.sets.length - 1 ? "next" : "done"}
                              value={set.reps ?? ""}
                              placeholder="0"
                              onFocus={(event) => { setFocusedSet({ exerciseId: exercise.id, setId: set.id, setIndex }); event.currentTarget.select(); }}
                              onChange={(event) => updateSet(exercise.id, set.id, { reps: numberFromInput(event.target.value) })}
                              onKeyDown={(event) => onSetInputKey(event, exercise.id, set.id, setIndex, "reps", setIndex === exercise.sets.length - 1)}
                            />
                            <button type="button" className={styles.completeSet} data-complete={set.completed} onClick={() => completeSet(exercise.id, set.id, setIndex)} aria-label={set.completed ? "Mark incomplete" : "Complete set"}><Check size={17} aria-hidden="true" /></button>
                          </div>
                          {isFocused && (
                            <div className={styles.quickSetTools}>
                              <button type="button" onClick={() => adjustWeight(exercise.id, set.id, -weightStep)}>−{weightStep}</button>
                              <button type="button" onClick={() => fillPrevious(exercise.id, set.id, setIndex)}>Previous</button>
                              <button type="button" onClick={() => adjustWeight(exercise.id, set.id, weightStep)}>+{weightStep}</button>
                              <button type="button" onClick={() => openPlateCalculator(exercise.id, set.id)}><Calculator size={14} />Plates</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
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
              );
            })}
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

        {prToast && <div className={styles.prToast}><Trophy size={17} /><span><strong>New PR</strong><small>{prToast}</small></span></div>}
        {exerciseTarget && renderExercisePicker()}
        {exerciseMenuId && renderExerciseMenu()}
        {plateCalc && renderPlateCalculator()}
      </section>
    );
  }

  return (
    <section className={styles.shell} aria-label="Gym">
      <header className={styles.topBar}>
        <div>
          <h1>{view === "workout" ? "Gym" : GYM_TABS.find((tab) => tab.id === view)?.label}</h1>
          {view === "workout" && atGym && <span className={styles.atGym}><MapPin size={11} aria-hidden="true" />At gym</span>}
        </div>
        <button type="button" className={styles.iconButton} onClick={() => setOpen(false)} aria-label="Close Gym"><X size={20} aria-hidden="true" /></button>
      </header>

      <main className={styles.mainScroll}>
        <GymDashboardViews
          view={view}
          state={state}
          prefs={prefs}
          library={library}
          records={records}
          recentSeven={recentSeven}
          recentThirty={recentThirty}
          editingRoutineId={editingRoutineId}
          newRoutineName={newRoutineName}
          bodyweightInput={bodyweightInput}
          expandedHistoryId={expandedHistoryId}
          notificationStatus={notificationStatus}
          locationStatus={locationStatus}
          locationSettingsEnabled={locationSettingsEnabled}
          onViewChange={setView}
          onStartQuickWorkout={startQuickWorkout}
          onStartRoutine={startRoutine}
          onRepeatWorkout={repeatWorkout}
          onEditingRoutineId={setEditingRoutineId}
          onNewRoutineName={setNewRoutineName}
          onAddRoutine={addRoutine}
          onUpdateRoutine={updateRoutine}
          onRemoveRoutineExercise={removeRoutineExercise}
          onOpenRoutineExercisePicker={(routineId) => openExercisePicker({ kind: "routine", routineId })}
          onDeleteRoutine={deleteRoutine}
          onExpandedHistoryId={setExpandedHistoryId}
          onDeleteHistory={deleteHistory}
          onSwitchUnit={switchUnit}
          onBodyweightInput={setBodyweightInput}
          onAddBodyweight={addBodyweight}
          onToggleRestAlerts={() => prefs.restAlerts ? setPrefs((current) => ({ ...current, restAlerts: false })) : void requestRestAlerts()}
          onToggleKeepAwake={() => setPrefs((current) => ({ ...current, keepAwake: !current.keepAwake }))}
          onSetCurrentGymLocation={setCurrentGymLocation}
          onLocationRadius={(radiusMeters) => setState((current) => current.location
            ? { ...current, location: { ...current.location, radiusMeters } }
            : current)}
        />
      </main>

      <nav className={styles.bottomTabs} aria-label="Gym navigation">
        {GYM_TABS.map((tab) => {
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
