"use client";

import {
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Dumbbell,
  History,
  MapPin,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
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

type GymView = "workout" | "routines" | "history" | "progress";
type ExerciseTarget = { kind: "workout" } | { kind: "routine"; routineId: string };

const GYM_TABS: Array<{ id: GymView; label: string; icon: typeof Dumbbell }> = [
  { id: "workout", label: "Workout", icon: Dumbbell },
  { id: "routines", label: "Routines", icon: RotateCcw },
  { id: "history", label: "History", icon: History },
  { id: "progress", label: "Progress", icon: BarChart3 },
];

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

export function GymSurface() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<GymView>("workout");
  const [state, setState] = useState<GymState>(loadGymState);
  const [clock, setClock] = useState(() => Date.now());
  const [exerciseTarget, setExerciseTarget] = useState<ExerciseTarget | null>(null);
  const [exerciseQuery, setExerciseQuery] = useState("");
  const [editingRoutineId, setEditingRoutineId] = useState<string | null>(null);
  const [newRoutineName, setNewRoutineName] = useState("");
  const [bodyweightInput, setBodyweightInput] = useState("");
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [atGym, setAtGym] = useState(false);
  const notifiedRestEnd = useRef<number | null>(null);

  useEffect(() => {
    saveGymState(state);
  }, [state]);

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
    const restEndsAt = state.activeWorkout?.restEndsAt;
    if (!restEndsAt) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [state.activeWorkout?.restEndsAt]);

  useEffect(() => {
    const restEndsAt = state.activeWorkout?.restEndsAt;
    if (!restEndsAt || restEndsAt > clock || notifiedRestEnd.current === restEndsAt) return;
    notifiedRestEnd.current = restEndsAt;
    navigator.vibrate?.([120, 70, 120]);
  }, [clock, state.activeWorkout?.restEndsAt]);

  useEffect(() => {
    const location = state.location;
    if (!location?.autoOpen || !navigator.geolocation) return;

    const checkLocation = () => {
      if (document.visibilityState !== "visible") return;
      navigator.geolocation.getCurrentPosition((position) => {
        const distance = distanceMeters(position.coords, {
          latitude: location.latitude,
          longitude: location.longitude,
        });
        const nearby = distance <= location.radiusMeters;
        setAtGym(nearby);
        if (nearby) {
          setOpen(true);
          setView("workout");
        }
      }, () => {
        // Auto-open is best-effort; manual Gym access always remains available.
      }, { enableHighAccuracy: false, maximumAge: 5 * 60_000, timeout: 8_000 });
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") checkLocation();
    };
    const initial = window.setTimeout(checkLocation, 350);
    const interval = window.setInterval(checkLocation, 3 * 60_000);
    window.addEventListener("focus", checkLocation);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
      window.removeEventListener("focus", checkLocation);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [state.location]);

  const library = useMemo(() => allGymExercises(state), [state]);
  const records = useMemo(() => exerciseRecords(state.history), [state.history]);
  const recentSeven = useMemo(() => workoutsInLastDays(state.history, 7), [state.history]);
  const recentThirty = useMemo(() => workoutsInLastDays(state.history, 30), [state.history]);
  const active = state.activeWorkout;
  const restRemaining = active?.restEndsAt ? Math.max(0, Math.ceil((active.restEndsAt - clock) / 1_000)) : 0;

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
  };

  const startQuickWorkout = () => {
    setState((current) => ({ ...current, activeWorkout: createQuickWorkout() }));
    setView("workout");
  };

  const discardWorkout = () => {
    if (!state.activeWorkout) return;
    if (!window.confirm("Discard this workout? Logged sets from this session will be removed.")) return;
    setState((current) => ({ ...current, activeWorkout: null }));
  };

  const completeWorkout = () => {
    const current = state.activeWorkout;
    if (!current) return;
    const log = finishLog(current);
    setState((previous) => ({
      ...previous,
      activeWorkout: null,
      history: [log, ...previous.history],
    }));
    setExpandedHistoryId(log.id);
    setView("history");
    navigator.vibrate?.(100);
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
      const exercises = workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: exercise.sets.map((set) => {
          if (set.id !== setId) return set;
          completedNow = !set.completed;
          return { ...set, completed: completedNow };
        }),
      });
      return {
        ...workout,
        exercises,
        restEndsAt: completedNow ? Date.now() + workout.restSeconds * 1_000 : workout.restEndsAt,
      };
    });
    setClock(Date.now());
  };

  const addSet = (exerciseId: string) => {
    updateActive((workout) => ({
      ...workout,
      exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: [...exercise.sets, createGymSet(exercise.sets.at(-1))],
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
    setExerciseQuery("");
  };

  const createCustomExercise = () => {
    const name = exerciseQuery.trim();
    if (!name) return;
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

  const updateRoutine = (id: string, patch: Partial<GymRoutine>) => {
    setState((current) => ({
      ...current,
      routines: current.routines.map((routine) => routine.id === id ? { ...routine, ...patch } : routine),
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
    if (!window.confirm("Delete this routine? Workout history will stay intact.")) return;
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
    if (!window.confirm("Delete this workout from history?")) return;
    setState((current) => ({ ...current, history: current.history.filter((workout) => workout.id !== id) }));
  };

  const addBodyweight = () => {
    const weight = numberFromInput(bodyweightInput);
    if (!weight || weight <= 0) return;
    const date = new Date().toISOString();
    setState((current) => ({
      ...current,
      bodyweight: [{ id: `weight-${crypto.randomUUID()}`, date, weight }, ...current.bodyweight].slice(0, 120),
    }));
    setBodyweightInput("");
  };

  const setCurrentGymLocation = () => {
    if (!navigator.geolocation) {
      setLocationStatus("Location is not available on this device.");
      return;
    }
    setLocationStatus("Finding this gym…");
    navigator.geolocation.getCurrentPosition((position) => {
      setState((current) => ({
        ...current,
        location: {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          radiusMeters: current.location?.radiusMeters ?? 180,
          label: current.location?.label ?? "My gym",
          autoOpen: true,
        },
      }));
      setAtGym(true);
      setLocationStatus("Saved. Gym Mode can open automatically when you arrive.");
    }, () => {
      setLocationStatus("Location permission was not available. You can still open Gym from More anytime.");
    }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 });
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

  return (
    <section className={styles.shell} aria-label="Gym Mode">
      <div className={styles.scroller}>
        <header className={styles.header}>
          <div className={styles.titleWrap}>
            <span className={styles.gymMark}><Dumbbell aria-hidden="true" size={20} /></span>
            <div>
              <span>{atGym ? "At your gym" : "Training"}</span>
              <h1>Gym</h1>
            </div>
          </div>
          <button className={styles.close} type="button" onClick={() => setOpen(false)} aria-label="Close Gym Mode">
            <X aria-hidden="true" size={21} />
          </button>
        </header>

        <nav className={styles.tabs} aria-label="Gym sections">
          {GYM_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button key={tab.id} type="button" data-active={view === tab.id} onClick={() => setView(tab.id)}>
                <Icon aria-hidden="true" size={16} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {view === "workout" && (
          <div className={styles.content}>
            {!active ? (
              <>
                <section className={styles.hero}>
                  <div>
                    <span className={styles.kicker}>Start training</span>
                    <h2>What are you hitting?</h2>
                    <p>Your workout stays one tap away while you move around the gym.</p>
                  </div>
                  <button className={styles.quickStart} type="button" onClick={startQuickWorkout}>
                    <Plus aria-hidden="true" size={20} /> Quick workout
                  </button>
                </section>

                <section className={styles.section}>
                  <div className={styles.sectionHeading}>
                    <div><span>Routines</span><h2>Your split</h2></div>
                    <button type="button" onClick={() => setView("routines")}>Manage <ChevronRight aria-hidden="true" size={15} /></button>
                  </div>
                  <div className={styles.routineGrid}>
                    {state.routines.map((routine) => (
                      <button className={styles.routineStart} type="button" key={routine.id} onClick={() => startRoutine(routine)}>
                        <span>{routine.exerciseIds.length} exercises</span>
                        <strong>{routine.name}</strong>
                        <em>Start <ChevronRight aria-hidden="true" size={15} /></em>
                      </button>
                    ))}
                  </div>
                </section>

                <section className={styles.glanceGrid}>
                  <article><span>This week</span><strong>{recentSeven.length}</strong><small>workouts</small></article>
                  <article><span>Last workout</span><strong>{state.history[0] ? formatWorkoutDuration(workoutDurationMinutes(state.history[0])) : "—"}</strong><small>{state.history[0]?.name ?? "No history yet"}</small></article>
                </section>
              </>
            ) : (
              <>
                <section className={styles.activeSummary}>
                  <div className={styles.activeTitleRow}>
                    <div>
                      <span>Active workout</span>
                      <input
                        aria-label="Workout name"
                        value={active.name}
                        onChange={(event) => updateActive((workout) => ({ ...workout, name: event.target.value }))}
                      />
                    </div>
                    <button type="button" className={styles.discard} onClick={discardWorkout}>Discard</button>
                  </div>
                  <div className={styles.liveStats}>
                    <span><Clock3 aria-hidden="true" size={14} /><strong>{formatWorkoutDuration(workoutDurationMinutes(active, clock))}</strong></span>
                    <span><Check aria-hidden="true" size={14} /><strong>{completedSetCount(active)} sets</strong></span>
                    <span><Weight aria-hidden="true" size={14} /><strong>{Math.round(workoutVolume(active)).toLocaleString()} {state.unit}</strong></span>
                  </div>
                </section>

                {active.restEndsAt && (
                  <section className={styles.restCard} data-done={restRemaining === 0}>
                    <div>
                      <span>{restRemaining > 0 ? "Rest timer" : "Ready"}</span>
                      <strong>{restRemaining > 0 ? secondsLabel(restRemaining) : "Go"}</strong>
                    </div>
                    <div className={styles.restActions}>
                      <button type="button" onClick={() => updateActive((workout) => ({ ...workout, restEndsAt: Math.max(Date.now(), (workout.restEndsAt ?? Date.now()) - 15_000) }))}>−15</button>
                      <button type="button" onClick={() => updateActive((workout) => ({ ...workout, restEndsAt: undefined }))}>Skip</button>
                      <button type="button" onClick={() => updateActive((workout) => ({ ...workout, restEndsAt: (workout.restEndsAt ?? Date.now()) + 15_000 }))}>+15</button>
                    </div>
                  </section>
                )}

                <div className={styles.exerciseStack}>
                  {active.exercises.map((exercise, exerciseIndex) => (
                    <article className={styles.exerciseCard} key={exercise.id}>
                      <header className={styles.exerciseHeader}>
                        <div>
                          <span>{exerciseIndex + 1}</span>
                          <div><strong>{exercise.name}</strong><small>{library.find((item) => item.id === exercise.exerciseId)?.muscle ?? "Exercise"}</small></div>
                        </div>
                        <button type="button" onClick={() => removeWorkoutExercise(exercise.id)} aria-label={`Remove ${exercise.name}`}><Trash2 aria-hidden="true" size={16} /></button>
                      </header>

                      <div className={styles.setHeader} aria-hidden="true">
                        <span>Set</span><span>{state.unit}</span><span>Reps</span><span>RPE</span><span>Done</span>
                      </div>
                      <div className={styles.setList}>
                        {exercise.sets.map((set, setIndex) => (
                          <div className={styles.setRow} data-complete={set.completed} key={set.id}>
                            <button className={styles.setNumber} type="button" onClick={() => removeSet(exercise.id, set.id)} aria-label={`Remove set ${setIndex + 1}`}>{setIndex + 1}</button>
                            <input
                              aria-label={`${exercise.name} set ${setIndex + 1} weight`}
                              inputMode="decimal"
                              value={set.weight ?? ""}
                              placeholder="0"
                              onChange={(event) => updateSet(exercise.id, set.id, { weight: numberFromInput(event.target.value) })}
                            />
                            <input
                              aria-label={`${exercise.name} set ${setIndex + 1} reps`}
                              inputMode="numeric"
                              value={set.reps ?? ""}
                              placeholder="0"
                              onChange={(event) => updateSet(exercise.id, set.id, { reps: numberFromInput(event.target.value) })}
                            />
                            <input
                              aria-label={`${exercise.name} set ${setIndex + 1} RPE`}
                              inputMode="decimal"
                              value={set.rpe ?? ""}
                              placeholder="—"
                              onChange={(event) => updateSet(exercise.id, set.id, { rpe: numberFromInput(event.target.value) })}
                            />
                            <button className={styles.completeSet} data-complete={set.completed} type="button" onClick={() => toggleSetComplete(exercise.id, set.id)} aria-label={set.completed ? "Mark set incomplete" : "Complete set"}>
                              <Check aria-hidden="true" size={17} />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button className={styles.addSet} type="button" onClick={() => addSet(exercise.id)}><Plus aria-hidden="true" size={15} /> Add set</button>
                      <details className={styles.exerciseNotes}>
                        <summary><MoreHorizontal aria-hidden="true" size={15} /> Exercise notes</summary>
                        <textarea
                          value={exercise.notes}
                          placeholder="Form cue, machine setting, pain-free variation…"
                          onChange={(event) => updateActive((workout) => ({
                            ...workout,
                            exercises: workout.exercises.map((item) => item.id === exercise.id ? { ...item, notes: event.target.value } : item),
                          }))}
                        />
                      </details>
                    </article>
                  ))}
                </div>

                <button className={styles.addExercise} type="button" onClick={() => openExercisePicker({ kind: "workout" })}>
                  <Plus aria-hidden="true" size={18} /> Add exercise
                </button>

                <label className={styles.workoutNotes}>
                  <span>Workout notes</span>
                  <textarea value={active.notes} placeholder="Anything worth remembering?" onChange={(event) => updateActive((workout) => ({ ...workout, notes: event.target.value }))} />
                </label>

                <button className={styles.finishWorkout} type="button" onClick={completeWorkout}>
                  <Check aria-hidden="true" size={19} /> Finish workout
                </button>
              </>
            )}
          </div>
        )}

        {view === "routines" && (
          <div className={styles.content}>
            <section className={styles.sectionIntro}>
              <span>Routines</span>
              <h2>Make starting automatic.</h2>
              <p>Build the workouts you repeat. Starting one carries forward your last weights and reps for each exercise.</p>
            </section>

            <div className={styles.newRoutine}>
              <input value={newRoutineName} placeholder="New routine name" aria-label="New routine name" onChange={(event) => setNewRoutineName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addRoutine(); }} />
              <button type="button" onClick={addRoutine}><Plus aria-hidden="true" size={17} /> Add</button>
            </div>

            <div className={styles.routineList}>
              {state.routines.map((routine) => {
                const editing = editingRoutineId === routine.id;
                const routineExercises = routine.exerciseIds.map((id) => library.find((exercise) => exercise.id === id)).filter((exercise): exercise is GymExerciseDefinition => Boolean(exercise));
                return (
                  <article className={styles.routineCard} key={routine.id}>
                    <button className={styles.routineCardTop} type="button" onClick={() => setEditingRoutineId(editing ? null : routine.id)}>
                      <div><strong>{routine.name}</strong><span>{routine.exerciseIds.length} exercises · {routine.restSeconds}s rest</span></div>
                      <ChevronDown aria-hidden="true" size={18} data-open={editing} />
                    </button>
                    <div className={styles.routineButtons}>
                      <button type="button" onClick={() => startRoutine(routine)}><Dumbbell aria-hidden="true" size={15} /> Start</button>
                      <button type="button" onClick={() => setEditingRoutineId(editing ? null : routine.id)}><Settings2 aria-hidden="true" size={15} /> Edit</button>
                    </div>
                    {editing && (
                      <div className={styles.routineEditor}>
                        <label><span>Name</span><input value={routine.name} onChange={(event) => updateRoutine(routine.id, { name: event.target.value })} /></label>
                        <label><span>Rest timer</span><select value={routine.restSeconds} onChange={(event) => updateRoutine(routine.id, { restSeconds: Number(event.target.value) })}><option value={60}>60 sec</option><option value={90}>90 sec</option><option value={120}>2 min</option><option value={180}>3 min</option></select></label>
                        <div className={styles.routineExercises}>
                          {routineExercises.map((exercise, index) => (
                            <div key={exercise.id}><span>{index + 1}</span><strong>{exercise.name}</strong><button type="button" onClick={() => removeRoutineExercise(routine.id, exercise.id)} aria-label={`Remove ${exercise.name}`}><X aria-hidden="true" size={15} /></button></div>
                          ))}
                          {routineExercises.length === 0 && <p>No exercises yet.</p>}
                        </div>
                        <button className={styles.editorAdd} type="button" onClick={() => openExercisePicker({ kind: "routine", routineId: routine.id })}><Plus aria-hidden="true" size={16} /> Add exercise</button>
                        <button className={styles.deleteRoutine} type="button" onClick={() => deleteRoutine(routine.id)}><Trash2 aria-hidden="true" size={15} /> Delete routine</button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {view === "history" && (
          <div className={styles.content}>
            <section className={styles.sectionIntro}>
              <span>History</span>
              <h2>Every session, saved.</h2>
              <p>Tap a workout to see exactly what you did, then repeat it when you want.</p>
            </section>
            {state.history.length === 0 ? (
              <section className={styles.emptyState}><History aria-hidden="true" size={24} /><strong>No workouts yet</strong><p>Finish your first session and it will show up here.</p></section>
            ) : (
              <div className={styles.historyList}>
                {state.history.map((workout) => {
                  const expanded = expandedHistoryId === workout.id;
                  return (
                    <article className={styles.historyCard} key={workout.id}>
                      <button className={styles.historyTop} type="button" onClick={() => setExpandedHistoryId(expanded ? null : workout.id)}>
                        <div><span>{formatGymDate(workout.endedAt)}</span><strong>{workout.name}</strong><small>{completedSetCount(workout)} sets · {formatWorkoutDuration(workoutDurationMinutes(workout))} · {Math.round(workoutVolume(workout)).toLocaleString()} {state.unit}</small></div>
                        <ChevronDown aria-hidden="true" size={18} data-open={expanded} />
                      </button>
                      {expanded && (
                        <div className={styles.historyDetails}>
                          {workout.exercises.map((exercise) => (
                            <div className={styles.historyExercise} key={exercise.id}>
                              <strong>{exercise.name}</strong>
                              <span>{exercise.sets.filter((set) => set.completed).map((set) => `${set.weight ?? 0}×${set.reps ?? 0}`).join(" · ") || "No completed sets"}</span>
                            </div>
                          ))}
                          {workout.notes && <p className={styles.historyNotes}>{workout.notes}</p>}
                          <div className={styles.historyActions}>
                            <button type="button" onClick={() => repeatWorkout(workout)}><RotateCcw aria-hidden="true" size={15} /> Repeat</button>
                            <button type="button" onClick={() => deleteHistory(workout.id)}><Trash2 aria-hidden="true" size={15} /> Delete</button>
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
          <div className={styles.content}>
            <section className={styles.progressGrid}>
              <article><span>7 days</span><strong>{recentSeven.length}</strong><small>workouts</small></article>
              <article><span>30-day volume</span><strong>{Math.round(thirtyDayVolume).toLocaleString()}</strong><small>{state.unit} lifted</small></article>
              <article><span>PR exercises</span><strong>{records.length}</strong><small>tracked lifts</small></article>
              <article><span>Bodyweight</span><strong>{latestWeight ? `${latestWeight} ${state.unit}` : "—"}</strong><small>latest log</small></article>
            </section>

            <section className={styles.progressSection}>
              <div className={styles.sectionHeading}><div><span>Bodyweight</span><h2>Trend</h2></div><div className={styles.unitSwitch}><button type="button" data-active={state.unit === "lb"} onClick={() => switchUnit("lb")}>lb</button><button type="button" data-active={state.unit === "kg"} onClick={() => switchUnit("kg")}>kg</button></div></div>
              <div className={styles.weightEntry}><input inputMode="decimal" value={bodyweightInput} placeholder={`Weight in ${state.unit}`} aria-label={`Bodyweight in ${state.unit}`} onChange={(event) => setBodyweightInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") addBodyweight(); }} /><button type="button" onClick={addBodyweight}>Log</button></div>
              {latestWeights.length > 0 ? (
                <div className={styles.weightChart} aria-label="Recent bodyweight trend">
                  {latestWeights.map((entry) => {
                    const height = 28 + ((entry.weight - weightMin) / weightRange) * 48;
                    return <div key={entry.id}><span style={{ height: `${height}px` }} /><small>{new Date(entry.date).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })}</small></div>;
                  })}
                </div>
              ) : <p className={styles.muted}>Log bodyweight whenever you want a trend. It is optional.</p>}
            </section>

            <section className={styles.progressSection}>
              <div className={styles.sectionHeading}><div><span>Personal records</span><h2>Best sets</h2></div><Trophy aria-hidden="true" size={20} /></div>
              {records.length === 0 ? <p className={styles.muted}>Complete weighted sets and your best lifts will appear here automatically.</p> : (
                <div className={styles.prList}>{records.slice(0, 12).map((record) => <div key={record.exerciseId}><span><strong>{record.name}</strong><small>Last trained {formatGymDate(record.lastPerformedAt)}</small></span><em>{record.heaviestWeight || "—"} {state.unit}</em></div>)}</div>
              )}
            </section>

            <section className={styles.progressSection}>
              <div className={styles.sectionHeading}><div><span>Arrival</span><h2>Gym location</h2></div><MapPin aria-hidden="true" size={20} /></div>
              <p className={styles.locationCopy}>Save your gym once. When the app is open and you arrive nearby, Gym Mode can open automatically. Manual access from More always works.</p>
              <button className={styles.locationButton} type="button" onClick={setCurrentGymLocation}><MapPin aria-hidden="true" size={17} /> {state.location ? "Update gym to my location" : "Set this location as my gym"}</button>
              {state.location && (
                <div className={styles.locationSettings}>
                  <label><span>Auto-open nearby</span><input type="checkbox" checked={state.location.autoOpen} onChange={(event) => setState((current) => current.location ? { ...current, location: { ...current.location, autoOpen: event.target.checked } } : current)} /></label>
                  <label><span>Trigger radius</span><select value={state.location.radiusMeters} onChange={(event) => setState((current) => current.location ? { ...current, location: { ...current.location, radiusMeters: Number(event.target.value) } } : current)}><option value={100}>100 m</option><option value={180}>180 m</option><option value={250}>250 m</option><option value={400}>400 m</option></select></label>
                </div>
              )}
              {locationStatus && <p className={styles.locationStatus}>{locationStatus}</p>}
            </section>
          </div>
        )}
      </div>

      {exerciseTarget && (
        <div className={styles.pickerBackdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setExerciseTarget(null); }}>
          <section className={styles.picker} role="dialog" aria-modal="true" aria-label="Choose exercise">
            <header><div><span>Exercise library</span><strong>{exerciseTarget.kind === "workout" ? "Add exercise" : "Add to routine"}</strong></div><button type="button" onClick={() => setExerciseTarget(null)} aria-label="Close exercise library"><X aria-hidden="true" size={20} /></button></header>
            <label className={styles.search}><Search aria-hidden="true" size={17} /><input autoFocus value={exerciseQuery} placeholder="Search exercises" onChange={(event) => setExerciseQuery(event.target.value)} /></label>
            <div className={styles.exerciseLibrary}>
              {filteredExercises.map((exercise) => (
                <button type="button" key={exercise.id} onClick={() => addExerciseToTarget(exercise)}><span><strong>{exercise.name}</strong><small>{exercise.muscle} · {exercise.equipment}</small></span><Plus aria-hidden="true" size={17} /></button>
              ))}
              {exerciseQuery.trim() && !library.some((exercise) => exercise.name.toLowerCase() === exerciseQuery.trim().toLowerCase()) && (
                <button className={styles.createExercise} type="button" onClick={createCustomExercise}><Sparkles aria-hidden="true" size={17} /><span><strong>Create “{exerciseQuery.trim()}”</strong><small>Add a custom exercise</small></span></button>
              )}
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
