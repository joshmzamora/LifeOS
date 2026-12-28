"use client";
import {
  MapPin,
  X,
} from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  allGymExercises,
  JOEL_PROGRAM,
  convertGymWeight,
  copyGymRoutines,
  createGymSet,
  createQuickWorkout,
  createWorkoutExercise,
  createWorkoutFromRoutine,
  createWorkoutFromHistory,
  exerciseRecords,
  latestExercisePerformance,
  readGymScreen,
  mergeGymStates,
  mergeLateGymEdits,
  completedSetCount,
  resumeGymDraft,
  withoutLoggedSets,
  selectGymSplit,
  isGymState,
  workoutsInLastDays,
  isCardioWorkoutExercise,
  type ActiveGymWorkout,
  type GymExerciseDefinition,
  type GymExerciseTarget,
  type GymRoutine,
  type GymSet,
  type GymState,
  type GymUnit,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import { loadNativeGymPrefs, saveNativeGymPrefs, type NativeGymPrefs } from "@/lib/gym/gym-native-preferences";
import { GymFocus } from "@/components/gym-focus";
import { GymRecap } from "@/components/gym-recap";
import { planExercise, withPlan, type Stop } from "@/lib/gym/gym-coach";
import { useGymRuntime } from "@/lib/gym/use-gym-runtime";
import { gymPendingSync, queuePersonalStateSync, resolveGymSyncConflict } from "@/lib/storage/personal-state-client";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { GYM_TABS, GymDashboardViews, type GymView } from "@/components/gym-dashboard-views";
import { ConfirmActionSheet } from "@/components/confirm-action-sheet";
import { GymExercisePicker, GymPlateCalculator } from "@/components/gym-overlays";
import {
  convertBodyweightDraft,
  convertExercise,
  convertSetUnit,
  convertWorkoutLogUnit,
  finishLog,
  hasRequiredGymSetValues,
  numberFromInput,
  patchGymSet,
  previousRoutineLog,
  previousSet,
  roundWeight,
  recordFinishedWorkout,
  createRecordCheck,
  setType,
  setsToCarryTo,
} from "@/lib/gym/gym-surface-helpers";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";
import { playHaptic } from "@/lib/haptics";
import { REC_CENTER_WEST_PROGRAM } from "@/lib/gym/rec-center-west-program";
import { countUse } from "@/lib/stats/count";
import { postGymXp } from "@/lib/suite/post-xp";

const GYM_COMPLETED_EVENT = "lifeos:gym-workout-completed";
type WorkoutLift = ActiveGymWorkout["exercises"][number];
type ExerciseTarget = { kind: "workout"; swap?: WorkoutLift } | { kind: "routine"; routineId: string };
type PlateCalcState = { exerciseId: string; setId: string; target: number; bar: number };

type GymSurfaceProps = {
  locationSettingsEnabled?: boolean;
  locationAutoOpenEnabled?: boolean;
};

/** What Undo puts back into the open workout: a set, or an exercise with its place in a superset. */
type RemovedPart = { workoutId: string; index: number; unit: GymUnit } & (
  | { kind: "set"; exerciseId: string; set: GymSet }
  | { kind: "exercise"; exercise: ActiveGymWorkout["exercises"][number]; partnerIds: string[] }
);

interface GymConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  run(): void;
}

export function GymSurface({
  locationSettingsEnabled = true,
  locationAutoOpenEnabled = true,
}: GymSurfaceProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<GymView>("workout");
  const [state, setState] = useState<GymState>(readGymScreen);
  const [prefs, setPrefs] = useState<NativeGymPrefs>(loadNativeGymPrefs);
  const [exerciseTarget, setExerciseTarget] = useState<ExerciseTarget | null>(null);
  const [exerciseQuery, setExerciseQuery] = useState("");
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [routinePanel, setRoutinePanel] = useState<"mine" | "joel">("mine");
  const [newRoutineName, setNewRoutineName] = useState("");
  const [programNotice, setProgramNotice] = useState<string | null>(null);
  const [bodyweightInput, setBodyweightInput] = useState("");
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [sessionWarning, setSessionWarning] = useState<string | null>(null);
  const [justFinished, setJustFinished] = useState<(GymWorkoutLog & { snapshotUnit: GymUnit }) | null>(null);
  const [deletedWorkout, setDeletedWorkout] = useState<(GymWorkoutLog & { snapshotUnit: GymUnit }) | null>(null);
  const [syncConflict, setSyncConflict] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState<string | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [keptCopy, setKeptCopy] = useState(false);
  const [swapUndo, setSwapUndo] = useState<{ before: WorkoutLift; after: WorkoutLift } | null>(null);
  const [removed, setRemoved] = useState<RemovedPart | null>(null);
  const [plateCalc, setPlateCalc] = useState<PlateCalcState | null>(null);
  const [prToast, setPrToast] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<GymConfirmation | null>(null);
  /** Kept here, so closing Gym in the middle of a workout doesn't lose the place. */
  const [focusedWorkout, setFocusedWorkout] = useState<string | null>(null);
  const [focusStop, setFocusStop] = useState<Stop | null>(null);
  const [recap, setRecap] = useState<{ log: GymWorkoutLog; xp: number | null } | null>(null);
  const finishingWorkoutIdRef = useRef<string | null>(null);

  const active = state.activeWorkout;
  // A new workout ends the last one's finish screen for good.
  if (active && recap) setRecap(null);
  const { gymLayout } = usePreferences();
  const simple = gymLayout === "simple";
  const { clock, atGym, setAtGym, refreshClock, saveFailed, wakeStatus, retryWake } = useGymRuntime({
    state,
    prefs,
    open,
    locationAutoOpenEnabled,
    setState,
    setOpen,
    setView,
    setEditingRoutineId,
  });
  const historicalPr = useMemo(() => createRecordCheck(state.history, state.unit), [state.history, state.unit]);
  const customExercises = state.customExercises;
  const library = useMemo(() => allGymExercises({ customExercises }), [customExercises]);
  // Gym often stays open overnight. A new day moves the windows below.
  useLocalDay();
  const showProgress = open && view === "progress";
  const showHome = open && !active && view === "workout";
  const records = useMemo(() => showProgress ? exerciseRecords(state.history) : [], [showProgress, state.history]);
  const recentSeven = showHome ? workoutsInLastDays(state.history, 7) : [];
  const weightStep = state.unit === "lb" ? 5 : 2.5;

  useEffect(() => {
    // A queued upload can still report a conflict that a merge just settled.
    const onConflict = () => void gymPendingSync().then((pending) => {
      setSyncConflict(pending);
      // The last merge's message is not about this conflict.
      if (pending) setRecoveryStatus(null);
    }, () => setSyncConflict(true));
    const onApplied = (event: Event) => {
      if ((event as CustomEvent<{ namespace?: string }>).detail?.namespace !== "gym") return;
      void gymPendingSync().then((pending) => { if (!pending) setSyncConflict(false); });
    };
    window.addEventListener("lifeos:gym-sync-conflict", onConflict);
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
    void gymPendingSync().then(setSyncConflict).catch(() => undefined);
    return () => {
      window.removeEventListener("lifeos:gym-sync-conflict", onConflict);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
    };
  }, []);

  const recoverCloudHistory = async () => {
    setRecovering(true);
    setRecoveryStatus(null);
    try {
      const before = state;
      // The background scan may not have queued the last few seconds yet, and
      // the merge reads only what is queued.
      await queuePersonalStateSync("gym", before);
      const result = await resolveGymSyncConflict();
      if (result.applied) {
        setState((current) => current === before ? result.state : mergeLateGymEdits(result.state, before, current));
        setSyncConflict(false);
        const known = new Set(before.recoveredActiveWorkouts?.map(({ id }) => id));
        setKeptCopy(Boolean(result.state.recoveredActiveWorkouts?.some(({ id }) => !known.has(id))));
        setRecoveryStatus("Your Gym changes, histories and recovery copies have been safely merged.");
      } else {
        setRecoveryStatus("Your recent edits are preserved. Close and reopen Gym to review the latest state, then retry if needed.");
      }
    } catch (error) {
      setRecoveryStatus(error instanceof Error ? error.message : "Gym sync recovery failed.");
    } finally { setRecovering(false); }
  };

  const confirmationSheet = (
    <ConfirmActionSheet
      open={confirmation !== null}
      title={confirmation?.title ?? ""}
      message={confirmation?.message ?? ""}
      confirmLabel={confirmation?.confirmLabel}
      destructive={confirmation?.destructive}
      onCancel={() => setConfirmation(null)}
      onConfirm={() => { confirmation?.run(); setConfirmation(null); }}
    />
  );

  const exportGymBackup = () => {
    const profileId = resolvePersonalProfile(profileLocalStorage())?.id ?? "none";
    const backup = JSON.stringify({ format: "lifeos-gym-backup-v1", profileId, state }, null, 2);
    const url = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `lifeos-${profileId}-gym-backup.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
  };

  const importGymBackup = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as { format?: unknown; profileId?: unknown; state?: unknown };
      const profileId = resolvePersonalProfile(profileLocalStorage())?.id ?? "none";
      if (data.format !== "lifeos-gym-backup-v1" || data.profileId !== profileId || !isGymState(data.state)) {
        setRecoveryStatus("Backup doesn't match the selected profile. Switch to Joel before importing Joel's workouts.");
        return;
      }
      const backup = data.state;
      setConfirmation({
        title: "Import this backup?",
        message: "Workouts you already have are kept.",
        confirmLabel: "Import backup",
        run: () => {
          setState((current) => mergeGymStates(current, backup));
          setRecoveryStatus("Backup imported without replacing existing workouts. New sessions will sync when connected.");
          setView("history");
        },
      });
    } catch {
      setRecoveryStatus("Couldn't read the backup. No workout was changed.");
    }
  };

  useEffect(() => {
    if (!prToast) return;
    const timer = window.setTimeout(() => setPrToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [prToast]);

  // Long enough to notice; then the advice is worth more than the offer.
  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [removed]);

  // Any edit to the replacement (including logging a set) retires Undo.
  const reversible = swapUndo && active?.exercises.includes(swapUndo.after) ? swapUndo : null;
  useEffect(() => {
    if (!swapUndo) return;
    const timer = window.setTimeout(() => setSwapUndo(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [swapUndo]);

  const updateActive = (change: (workout: ActiveGymWorkout) => ActiveGymWorkout) => {
    setState((current) => current.activeWorkout
      ? { ...current, activeWorkout: change(current.activeWorkout) }
      : current);
  };

  const switchUnit = (nextUnit: GymUnit) => {
    if (state.unit === nextUnit) return;
    setBodyweightInput((draft) => convertBodyweightDraft(draft, state.unit, nextUnit));
    setState((current) => {
      if (current.unit === nextUnit) return current;
      return {
        ...current,
        unit: nextUnit,
        activeWorkout: current.activeWorkout ? {
          ...current.activeWorkout,
          exercises: current.activeWorkout.exercises.map((exercise) => convertExercise(exercise, current.unit, nextUnit)),
        } : null,
        history: current.history.map((workout) => ({
          ...workout,
          exercises: workout.exercises.map((exercise) => convertExercise(exercise, current.unit, nextUnit)),
        })),
        recoveredActiveWorkouts: current.recoveredActiveWorkouts?.map((workout) => ({
          ...workout,
          exercises: workout.exercises.map((exercise) => convertExercise(exercise, current.unit, nextUnit)),
        })),
        bodyweight: current.bodyweight.map((entry) => ({
          ...entry,
          weight: convertGymWeight(entry.weight, current.unit, nextUnit),
        })),
      };
    });
  };

  const startRoutine = (routine: GymRoutine) => {
    setState((current) => current.activeWorkout ? current : ({
      ...current,
      activeWorkout: withPlan(createWorkoutFromRoutine(routine, current, previousRoutineLog(current, routine.id)), current.history, current.unit, library, prefs.equipment),
    }));
    setSessionWarning(null);
    setJustFinished(null);
    setView("workout");
    playHaptic("confirm");
  };

  const resumeRecoveredWorkout = (workoutId: string) => {
    setState((current) => resumeGymDraft(current, workoutId));
    setSessionWarning(null);
    setView("workout");
    playHaptic("confirm");
  };

  const startQuickWorkout = () => {
    setState((current) => current.activeWorkout ? current : { ...current, activeWorkout: createQuickWorkout() });
    setSessionWarning(null);
    setJustFinished(null);
    setView("workout");
    playHaptic("confirm");
  };

  const discardWorkout = () => {
    if (!active) return;
    setConfirmation({
      title: "Discard workout?",
      message: "Every set logged in this session will be removed.",
      confirmLabel: "Discard workout",
      destructive: true,
      run: () => setState((current) => ({ ...current, activeWorkout: null })),
    });
  };

  const exerciseIsCardio = (exercise: ActiveGymWorkout["exercises"][number]) => {
    const definition = library.find((item) => item.id === exercise.exerciseId);
    return isCardioWorkoutExercise(exercise, definition);
  };

  const completeWorkout = () => {
    if (!active) return;
    if (finishingWorkoutIdRef.current === active.id) return;
    if (active.exercises.some((exercise) => exercise.sets.some((set) =>
      set.completed && !hasRequiredGymSetValues(set, exerciseIsCardio(exercise))))) {
      setSessionWarning("Fix missing reps or cardio duration in completed sets before finishing.");
      return;
    }
    const completed = active.exercises.reduce((count, exercise) => count + exercise.sets.filter((set) => set.completed).length, 0);
    const total = active.exercises.reduce((count, exercise) => count + exercise.sets.length, 0);
    if (completed === 0) {
      setSessionWarning("Complete at least one set before finishing.");
      return;
    }
    if (!completedSetCount(withoutLoggedSets(finishLog(active), state.history))) {
      setSessionWarning("These sets are already in Past workouts. Log something new, or discard this copy.");
      return;
    }
    if (completed < total) {
      const open = total - completed;
      setConfirmation({
        title: "Finish workout?",
        message: `${open} ${open === 1 ? "set isn't" : "sets aren't"} logged yet.`,
        confirmLabel: "Finish workout",
        run: () => saveFinishedWorkout(active),
      });
      return;
    }
    saveFinishedWorkout(active);
  };

  const saveFinishedWorkout = (active: ActiveGymWorkout) => {
    if (finishingWorkoutIdRef.current === active.id) return;
    const log = withoutLoggedSets(finishLog(active), state.history);
    finishingWorkoutIdRef.current = active.id;
    setState((current) => recordFinishedWorkout(current, log));
    setSessionWarning(null);
    // Undo brings the whole workout back.
    setJustFinished({ ...log, exercises: active.exercises, snapshotUnit: state.unit });
    setExpandedHistoryId(log.id);
    setView("history");
    window.dispatchEvent(new Event(GYM_COMPLETED_EVENT));
    playHaptic("celebration");
    const awarded = postGymXp(log, state.history, "forward");
    setRecap({ log, xp: awarded?.xp ?? null });
  };

  const undoFinish = () => {
    if (!justFinished) return;
    finishingWorkoutIdRef.current = null;
    const restored: ActiveGymWorkout = {
      id: justFinished.id,
      routineId: justFinished.routineId,
      name: justFinished.name,
      startedAt: justFinished.startedAt,
      notes: justFinished.notes,
      restSeconds: justFinished.restSeconds,
      exercises: justFinished.exercises,
    };
    setState((current) => current.activeWorkout ? current : ({
      ...current,
      activeWorkout: { ...restored, exercises: convertWorkoutLogUnit(justFinished, justFinished.snapshotUnit, current.unit).exercises },
      history: current.history.filter((workout) => workout.id !== justFinished.id),
    }));
    postGymXp(state.history.find(({ id }) => id === justFinished.id) ?? justFinished, state.history, "reversal");
    setRecap(null);
    setJustFinished(null);
    setView("workout");
  };

  const updateSet = (exerciseId: string, setId: string, patch: Partial<GymSet>, carry?: string[]) => {
    const targets = carry?.length ? new Set(carry) : null;
    if (sessionWarning) setSessionWarning(null);
    updateActive((workout) => ({
      ...workout,
      ...(patch.completed === false ? { restEndsAt: undefined } : {}),
      exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: exercise.sets.map((set) => set.id === setId || targets?.has(set.id) ? patchGymSet(set, patch, exerciseIsCardio(exercise)) : set),
      }),
    }));
  };

  const completeSet = (exerciseId: string, setId: string, setIndex: number) => {
    if (!active) return false;
    const exerciseIndex = active.exercises.findIndex((item) => item.id === exerciseId);
    const exercise = active.exercises[exerciseIndex];
    const currentSet = exercise?.sets.find((set) => set.id === setId);
    if (!exercise || !currentSet) return false;

    if (currentSet.completed) {
      updateSet(exerciseId, setId, { completed: false });
      playHaptic("confirm");
      return false;
    }

    const previous = currentSet.weight == null ? previousSet(state.history, exercise.exerciseId, setIndex, exercise.sets) : undefined;
    const isCardio = exerciseIsCardio(exercise);
    if (isCardio && (!currentSet.cardio?.durationSeconds || currentSet.cardio.durationSeconds <= 0)) {
      setSessionWarning("Enter a duration for the cardio interval before completing it.");
      return false;
    }
    const resolvedWeight = currentSet.weight ?? previous?.weight ?? null;
    const resolvedReps = currentSet.reps;
    if (!isCardio && (!resolvedReps || resolvedReps <= 0)) {
      setSessionWarning("Enter reps before completing this set.");
      return false;
    }
    const restEndsAt = !isCardio && active.restSeconds > 0 ? Date.now() + active.restSeconds * 1000 : undefined;
    const message = historicalPr(active, exercise.exerciseId, resolvedWeight, resolvedReps, setType(currentSet));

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
      restEndsAt,
    }));
    setSessionWarning(null);
    // A removed exercise can hold several logged sets, so that offer keeps its full time.
    setRemoved((current) => current?.kind === "set" ? null : current);
    refreshClock();
    if (message) setPrToast(message);
    playHaptic(message ? "celebration" : "success");
    countUse("set-log");
    return true;
  };

  const addSet = (exerciseId: string) => {
    playHaptic("selection");
    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: [...exercise.sets, createGymSet(exercise.sets[exercise.sets.length - 1])],
      }),
    }));
  };

  const removeSet = (exerciseId: string, setId: string) => {
    const exercise = active?.exercises.find((entry) => entry.id === exerciseId);
    const index = exercise?.sets.findIndex((set) => set.id === setId) ?? -1;
    if (!active || !exercise || index < 0 || exercise.sets.length <= 1) return;
    setRemoved({ kind: "set", workoutId: active.id, exerciseId, set: exercise.sets[index], index, unit: state.unit });
    setSessionWarning(null);
    playHaptic("selection");
    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.map((item) => item.id !== exerciseId ? item : {
        ...item, sets: item.sets.filter((set) => set.id !== setId),
      }),
    }));
  };

  const restoreRemoved = () => {
    if (!removed) return;
    const { index } = removed;
    updateActive((workout) => {
      if (workout.id !== removed.workoutId) return workout;
      if (removed.kind === "set") return {
        ...workout,
        exercises: workout.exercises.map((exercise) => exercise.id !== removed.exerciseId || exercise.sets.some((set) => set.id === removed.set.id)
          ? exercise : { ...exercise,
            sets: [...exercise.sets.slice(0, index), convertSetUnit(removed.set, removed.unit, state.unit), ...exercise.sets.slice(index)],
          }),
      };
      if (workout.exercises.some((exercise) => exercise.id === removed.exercise.id)) return workout;
      const { supersetGroup } = removed.exercise;
      // A partner that joined another superset meanwhile stays there.
      const partners = new Set(workout.exercises.filter((exercise) => removed.partnerIds.includes(exercise.id) && !exercise.supersetGroup).map(({ id }) => id));
      const exercises = workout.exercises.map((exercise) => partners.has(exercise.id) ? { ...exercise, supersetGroup } : exercise);
      const restored = convertExercise(removed.exercise, removed.unit, state.unit);
      exercises.splice(index, 0, supersetGroup && !partners.size ? { ...restored, supersetGroup: undefined } : restored);
      return { ...workout, exercises };
    });
    if (removed.kind === "exercise") setFocusStop({ exerciseId: removed.exercise.id, setId: "" });
    setRemoved(null);
  };

  const removeWorkoutExercise = (exerciseId: string) => {
    const index = active?.exercises.findIndex((exercise) => exercise.id === exerciseId) ?? -1;
    if (!active || index < 0) return;
    const exercise = active.exercises[index];
    setRemoved({ kind: "exercise", workoutId: active.id, exercise, index, unit: state.unit,
      partnerIds: exercise.supersetGroup ? active.exercises.filter((item) => item !== exercise && item.supersetGroup === exercise.supersetGroup).map(({ id }) => id) : [] });
    setSessionWarning(null);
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
    playHaptic("selection");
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
    playHaptic("confirm");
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
  };

  const openExercisePicker = (target: ExerciseTarget) => {
    setExerciseTarget(target);
    setExerciseQuery("");
  };

  const addExerciseToTarget = (definition: GymExerciseDefinition) => {
    if (!exerciseTarget) return;
    if (exerciseTarget.kind === "workout") {
      const added = planExercise(createWorkoutExercise(definition, latestExercisePerformance(state.history, definition.id)), state.history, state.unit, definition, prefs.equipment);
      const before = exerciseTarget.swap;
      if (before) {
        setExerciseTarget(null);
        if (!active?.exercises.includes(before) || before.sets.some(set => set.completed)
          || active.exercises.some(item => item.exerciseId === definition.id)) return;
        // Keep the position and pairing, but use a fresh ID so a second phone cannot merge the old lift’s sets into this one.
        const after = { ...added, supersetGroup: before.supersetGroup };
        updateActive(workout => ({ ...workout, exercises: workout.exercises.map(item => item === before ? after : item) }));
        setSwapUndo({ before, after });
        setFocusStop({ exerciseId: after.id, setId: "" });
        return;
      }
      setFocusStop({ exerciseId: added.id, setId: "" });
      setState((current) => {
        if (!current.activeWorkout) return current;
        return {
          ...current,
          activeWorkout: {
            ...current.activeWorkout,
            exercises: [...current.activeWorkout.exercises, added],
          },
        };
      });
    } else {
      const routineId = exerciseTarget.routineId;
      setState((current) => ({
        ...current,
        routines: current.routines.map((routine) => routine.id !== routineId || routine.exerciseIds.includes(definition.id)
          ? routine
          : {
              ...routine,
              exerciseIds: [...routine.exerciseIds, definition.id],
              targets: { ...routine.targets, [definition.id]: { sets: 3, minReps: 8, maxReps: 12 } },
            }),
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

  const updateRoutineTarget = (routineId: string, exerciseId: string, field: keyof GymExerciseTarget, value: number) => {
    if (!Number.isFinite(value)) return;
    setState((current) => ({
      ...current,
      routines: current.routines.map((routine) => {
        if (routine.id !== routineId || !routine.exerciseIds.includes(exerciseId)) return routine;
        const previous = routine.targets?.[exerciseId] ?? { sets: 1, minReps: 8, maxReps: 12 };
        const next = {
          ...previous,
          [field]: Math.max(1, Math.min(field === "sets" ? 12 : 100, Math.round(value))),
        };
        if (next.minReps > next.maxReps) {
          if (field === "minReps") next.maxReps = next.minReps;
          else next.minReps = next.maxReps;
        }
        return { ...routine, targets: { ...routine.targets, [exerciseId]: next } };
      }),
    }));
  };

  const moveRoutine = (routineId: string, direction: -1 | 1) => {
    setState((current) => {
      const index = current.routines.findIndex((routine) => routine.id === routineId);
      const next = index + direction;
      if (index < 0 || next < 0 || next >= current.routines.length) return current;
      const routines = [...current.routines];
      [routines[index], routines[next]] = [routines[next], routines[index]];
      return { ...current, routines };
    });
  };

  const moveRoutineExercise = (routineId: string, exerciseId: string, direction: -1 | 1) => {
    setState((current) => ({
      ...current,
      routines: current.routines.map((routine) => {
        if (routine.id !== routineId) return routine;
        const index = routine.exerciseIds.indexOf(exerciseId);
        const next = index + direction;
        if (index < 0 || next < 0 || next >= routine.exerciseIds.length) return routine;
        const exerciseIds = [...routine.exerciseIds];
        [exerciseIds[index], exerciseIds[next]] = [exerciseIds[next], exerciseIds[index]];
        return { ...routine, exerciseIds };
      }),
    }));
  };

  const copyJoelProgram = (routineId?: string) => {
    const originals = routineId ? JOEL_PROGRAM.filter((routine) => routine.id === routineId) : JOEL_PROGRAM;
    if (!originals.length) return;
    const copies = copyGymRoutines(originals);
    setState((current) => ({ ...current, routines: [...current.routines, ...copies] }));
    setRoutinePanel("mine");
    // Bulk copy should reveal all imported workouts, not only the first editor.
    setEditingRoutineId(routineId ? copies[0].id : null);
    setProgramNotice(`Copied ${copies.length} ${copies.length === 1 ? "workout" : "workouts"} into your Gym. Your copies are independent and editable.`);
    playHaptic("confirm");
  };

  const copyWestProgram = (routineId?: string) => {
    const originals = routineId ? REC_CENTER_WEST_PROGRAM.filter((routine) => routine.id === routineId) : REC_CENTER_WEST_PROGRAM;
    if (!originals.length) return;
    const copies = copyGymRoutines(originals);
    setState((current) => ({ ...current, routines: [...current.routines, ...copies] }));
    setRoutinePanel("mine");
    setEditingRoutineId(routineId ? copies[0].id : null);
    setProgramNotice(`Copied ${copies.length} ${copies.length === 1 ? "West workout" : "West workouts"} into your Gym. Your copies are independent and editable.`);
    playHaptic("confirm");
  };

  const removeRoutineExercise = (routineId: string, exerciseId: string) => {
    setState((current) => ({
      ...current,
      routines: current.routines.map((routine) => routine.id === routineId
        ? {
          ...routine,
          exerciseIds: routine.exerciseIds.filter((id) => id !== exerciseId),
          targets: routine.targets && Object.fromEntries(Object.entries(routine.targets).filter(([id]) => id !== exerciseId)),
        }
        : routine),
    }));
  };

  const deleteRoutine = (routineId: string) => {
    setConfirmation({
      title: "Delete workout?",
      message: "This removes the routine. Sessions you already logged stay in History.",
      confirmLabel: "Delete workout",
      destructive: true,
      run: () => {
        setState((current) => ({ ...current, routines: current.routines.filter((routine) => routine.id !== routineId) }));
        setEditingRoutineId(null);
      },
    });
  };

  const repeatWorkout = (log: GymWorkoutLog) => {
    setState((current) => current.activeWorkout ? current : {
      ...current,
      activeWorkout: withPlan(createWorkoutFromHistory(log), current.history, current.unit, library, prefs.equipment),
    });
    setJustFinished(null);
    setView("workout");
  };

  const updateHistory = (workout: GymWorkoutLog) => {
    setState((current) => ({
      ...current, history: current.history.map((entry) => entry.id === workout.id ? workout : entry),
    }));
    setJustFinished(null);
  };

  const deleteHistory = (id: string) => {
    const entry = state.history.find((workout) => workout.id === id);
    if (!entry) return;
    setConfirmation({
      title: "Delete workout?",
      message: `${entry.name} will be removed from History. You can undo this right after.`,
      confirmLabel: "Delete workout",
      destructive: true,
      run: () => removeHistoryEntry(entry),
    });
  };

  const removeHistoryEntry = (entry: GymWorkoutLog) => {
    const { id } = entry;
    postGymXp(entry, state.history, "reversal");
    setDeletedWorkout({ ...entry, snapshotUnit: state.unit });
    setState((current) => ({ ...current, history: current.history.filter((workout) => workout.id !== id) }));
    setJustFinished(null);
  };

  const restoreDeleted = () => {
    if (!deletedWorkout) return;
    const { snapshotUnit, ...log } = deletedWorkout;
    setState((current) => current.history.some((entry) => entry.id === deletedWorkout.id)
      ? current
      : { ...current, history: [...current.history, convertWorkoutLogUnit(log, snapshotUnit, current.unit)].sort((a,b) => b.endedAt.localeCompare(a.endedAt)) });
    postGymXp(log, state.history, "restore");
    setDeletedWorkout(null);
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
    const normalize = (text: string) => text.toLowerCase().replace(/[-_]/g, " ").trim();
    const query = normalize(exerciseQuery);
    if (!query) return library;
    const words = query.split(/\s+/);
    return library.filter(exercise => {
      const terms = normalize(`${exercise.name} ${exercise.muscle} ${exercise.equipment} ${exercise.id.startsWith("custom-") ? "" : exercise.id}`);
      return words.every(word => terms.includes(word));
    });
  }, [exerciseQuery, library]);

  const tabs = active ? GYM_TABS.filter(tab => tab.id !== "routines") : GYM_TABS;
  const onGymTabKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    const currentButton = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-gym-tab]");
    if (!currentButton) return;
    const currentIndex = tabs.findIndex((tab) => tab.id === currentButton.dataset.gymTab);
    if (currentIndex < 0) return;
    const nextIndex = event.key === "Home" ? 0
      : event.key === "End" ? tabs.length - 1
        : (currentIndex + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    setView(nextTab.id);
    event.currentTarget.querySelector<HTMLButtonElement>(`button[data-gym-tab="${nextTab.id}"]`)?.focus();
  };

  if (!open) return null;

  if (active && view !== "history" && view !== "progress") {
    const swapping = exerciseTarget?.kind === "workout" ? exerciseTarget.swap : undefined;
    const undoRemoval = removed?.workoutId === active.id ? removed : null;
    return (
      <>
        <GymFocus key={active.id} active={active} state={state} library={library} clock={clock} weightStep={weightStep} record={prToast}
          listMode={simple && focusedWorkout !== active.id}
          onToggleMode={simple ? () => setFocusedWorkout(current => current === active.id ? null : active.id) : undefined}
          stop={focusStop} onStop={setFocusStop}
          warning={undoRemoval ? null : sessionWarning ?? (saveFailed && !syncConflict ? "This isn’t saving. Your phone may be out of storage." : null)}
          offer={undoRemoval ? { text: `${sessionWarning ? `${sessionWarning} ` : ""}${undoRemoval.kind === "set" ? "Set" : undoRemoval.exercise.name} removed.`, action: "Undo", onAction: restoreRemoved }
            : syncConflict ? { text: recoveryStatus ?? (saveFailed ? "This isn’t saving, and another device changed this workout." : "Another device changed this workout."), action: recovering ? "Merging…" : "Merge", busy: recovering, onAction: () => void recoverCloudHistory() }
              : keptCopy ? { text: `Merged. An unfinished copy with different sets is kept ${simple ? "on the Gym tab" : "in the workout log"}.`, action: "OK", onAction: () => setKeptCopy(false) } : reversible && !sessionWarning && !saveFailed ? {
                text: "Swapped for today.", action: "Undo", onAction: () => {
                  updateActive(workout => ({ ...workout, exercises: workout.exercises.map(item => item === reversible.after ? reversible.before : item) }));
                  setSwapUndo(null);
                  setFocusStop({ exerciseId: reversible.before.id, setId: "" });
                },
              } : null}
          edits={{
            screen: {
              enabled: prefs.keepAwake, status: wakeStatus, retry: retryWake,
              toggle: () => setPrefs(current => ({ ...current, keepAwake: !current.keepAwake })),
            },
            onRename: (name) => updateActive((workout) => ({ ...workout, name })),
            onWorkoutNotes: (notes) => updateActive((workout) => ({ ...workout, notes })),
            onAddExercise: () => { playHaptic("selection"); openExercisePicker({ kind: "workout" }); },
            onDiscard: discardWorkout,
            onMoveExercise: moveExercise,
            onToggleSuperset: toggleSupersetWithNext,
            onSwapExercise: swap => { playHaptic("selection"); openExercisePicker({ kind: "workout", swap }); },
            onRemoveExercise: removeWorkoutExercise,
            onExerciseNotes: (exerciseId, notes) => updateActive((workout) => ({ ...workout, exercises: workout.exercises.map((item) => item.id === exerciseId ? { ...item, notes } : item) })),
            unit: state.unit,
            equipment: prefs.equipment,
            onEquipment: (id, grid) => {
              const key = `${state.unit}:${id}`;
              const equipment = { ...prefs.equipment };
              if (grid) equipment[key] = grid;
              else delete equipment[key];
              const next = { ...prefs, equipment };
              if (!saveNativeGymPrefs(next)) return false;
              setPrefs(next);
              return true;
            },
            onWarmup: (exercise, plan) => {
              if (!active.exercises.includes(exercise) || !plan.length || exercise.sets.some(set => set.completed || set.type === "warmup")) return;
              const warmups = plan.map(row => ({ ...createGymSet(), ...row, type: "warmup" as const }));
              updateActive(workout => ({ ...workout, exercises: workout.exercises.map(item => item === exercise
                ? { ...item, sets: [...warmups, ...item.sets] } : item) }));
              setFocusStop({ exerciseId: exercise.id, setId: warmups[0].id });
              playHaptic("selection");
            },
            onRemoveSet: removeSet,
            onOpenPlate: openPlateCalculator,
            onUpdateSet: updateSet,
          }}
          onClose={() => { setFocusStop(null); setOpen(false); }} onFinish={completeWorkout} onAddSet={addSet} onCompleteSet={completeSet} />
        {exerciseTarget && (
          <GymExercisePicker query={exerciseQuery} exercises={filteredExercises} library={library} onQuery={setExerciseQuery}
            swapName={swapping?.name} source={swapping && library.find(lift => lift.id === swapping.exerciseId)}
            existingExerciseIds={swapping ? active.exercises.map(item => item.exerciseId) : undefined}
            onClose={() => setExerciseTarget(null)} onSelect={addExerciseToTarget} onCreate={createCustomExercise} />
        )}
        {plateCalc && (
          <GymPlateCalculator value={plateCalc} unit={state.unit}
            onTarget={(target) => setPlateCalc((current) => current ? { ...current, target } : current)}
            onBar={(bar) => setPlateCalc((current) => current ? { ...current, bar } : current)}
            onClose={() => setPlateCalc(null)}
            onUse={() => {
              const exercise = active.exercises.find(({ id }) => id === plateCalc.exerciseId);
              const weight = roundWeight(plateCalc.target);
              updateSet(plateCalc.exerciseId, plateCalc.setId, { weight }, exercise && setsToCarryTo(exercise, plateCalc.setId));
              setPlateCalc(null);
            }} />
        )}
        {confirmationSheet}
      </>
    );
  }

  if (recap && !active) {
    return <GymRecap log={recap.log} state={state} library={library} equipment={prefs.equipment} xp={recap.xp} onUndo={undoFinish}
      warning={saveFailed ? "This workout isn’t saved yet. Your phone may be out of storage. Export a backup from Past workouts." : null}
      onDone={() => { setRecap(null); if (simple && !saveFailed) setOpen(false); }} />;
  }

  return (
    <section className={styles.shell} aria-label="Gym" data-lifeos-haptic="manual">
      <header className={styles.topBar}>
        <div>
          <h1 className="lifeos-page-title">{view === "workout" ? "Gym" : tabs.find((tab) => tab.id === view)?.label}</h1>
          {view === "workout" && atGym && <span className={styles.atGym}><MapPin size={11} aria-hidden="true" />At gym</span>}
        </div>
        <button type="button" className={styles.iconButton} onClick={() => setOpen(false)} aria-label="Close Gym"><X size={20} aria-hidden="true" /></button>
      </header>

      <div className={styles.mainScroll}>
        {syncConflict && <div className="gym-session-warning" role="alert">Gym sync conflict. Both versions are recoverable. <button type="button" disabled={recovering} onClick={() => void recoverCloudHistory()}>{recovering ? "Merging…" : "Merge Gym changes"}</button></div>}
        {saveFailed && <p className="gym-session-warning" role="alert">Gym changes couldn&apos;t be saved on this device. Export a backup from History before leaving.</p>}
        {recoveryStatus && <p className="gym-session-warning" role="status">{recoveryStatus}</p>}
        <GymDashboardViews
          view={view}
          state={state}
          onChooseSplit={split => setState(current => selectGymSplit(current, split))}
          prefs={prefs}
          library={library}
          records={records}
          recentSeven={recentSeven}
          editingRoutineId={editingRoutineId}
          routinePanel={routinePanel}
          onRoutinePanelChange={(next) => { setEditingRoutineId(null); setRoutinePanel(next); }}
          onEditRoutine={(id) => { setRoutinePanel("mine"); setEditingRoutineId(id); setView("routines"); }}
          onOpenJoelProgram={() => { setEditingRoutineId(null); setRoutinePanel("joel"); setView("routines"); }}
          newRoutineName={newRoutineName}
          importNotice={programNotice}
          bodyweightInput={bodyweightInput}
          expandedHistoryId={expandedHistoryId}
          locationStatus={locationStatus}
          locationSettingsEnabled={locationSettingsEnabled}
          onStartQuickWorkout={startQuickWorkout}
          onStartRoutine={startRoutine}
          onResumeRecoveredWorkout={resumeRecoveredWorkout}
          saveFailed={saveFailed}
          onRepeatWorkout={repeatWorkout}
          onEditingRoutineId={setEditingRoutineId}
          onNewRoutineName={setNewRoutineName}
          onAddRoutine={addRoutine}
          onUpdateRoutine={updateRoutine}
          onUpdateRoutineTarget={updateRoutineTarget}
          onMoveRoutine={moveRoutine}
          onMoveRoutineExercise={moveRoutineExercise}
          onCopyJoelProgram={copyJoelProgram}
          onCopyWestProgram={copyWestProgram}
          onRemoveRoutineExercise={removeRoutineExercise}
          onOpenRoutineExercisePicker={(routineId) => openExercisePicker({ kind: "routine", routineId })}
          onDeleteRoutine={deleteRoutine}
          onExpandedHistoryId={setExpandedHistoryId}
          onDeleteHistory={deleteHistory}
          onUpdateHistory={updateHistory}
          deletedWorkout={deletedWorkout}
          onRestoreDeleted={restoreDeleted}
          onExportGymBackup={exportGymBackup}
          onImportGymBackup={importGymBackup}
          finishedWorkoutId={justFinished?.id ?? null}
          onUndoFinish={undoFinish}
          onSwitchUnit={switchUnit}
          onBodyweightInput={setBodyweightInput}
          onAddBodyweight={addBodyweight}
          onToggleKeepAwake={() => setPrefs((current) => ({ ...current, keepAwake: !current.keepAwake }))}
          onSetCurrentGymLocation={setCurrentGymLocation}
          onLocationRadius={(radiusMeters) => setState((current) => current.location
            ? { ...current, location: { ...current.location, radiusMeters } }
            : current)}
        />
      </div>

      <nav className={styles.bottomTabs} aria-label="Gym navigation" onKeyDown={onGymTabKeyDown}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button type="button" key={tab.id} data-gym-tab={tab.id} data-active={view === tab.id} aria-current={view === tab.id ? "page" : undefined} onClick={() => { playHaptic("selection"); if (tab.id !== "routines") setEditingRoutineId(null); setView(tab.id); }}>
              <Icon size={20} strokeWidth={view === tab.id ? 2.2 : 1.8} aria-hidden="true" />
              <span>{active && tab.id === "workout" ? "Resume" : tab.label}</span>
            </button>
          );
        })}
      </nav>

      {exerciseTarget && (
        <GymExercisePicker
          query={exerciseQuery}
          exercises={filteredExercises}
          library={library}
          existingExerciseIds={exerciseTarget.kind === "routine"
            ? state.routines.find((routine) => routine.id === exerciseTarget.routineId)?.exerciseIds
            : undefined}
          onQuery={setExerciseQuery}
          onClose={() => setExerciseTarget(null)}
          onSelect={addExerciseToTarget}
          onCreate={createCustomExercise}
        />
      )}
      {confirmationSheet}
    </section>
  );
}
