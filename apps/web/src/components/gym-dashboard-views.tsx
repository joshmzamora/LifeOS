"use client";

import {
  BarChart3,
  Bell,
  BellOff,
  ChevronDown,
  ChevronRight,
  Dumbbell,
  History,
  MapPin,
  Moon,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import {
  completedSetCount,
  formatGymDate,
  formatWorkoutDuration,
  workoutDurationMinutes,
  workoutVolume,
  type ExerciseRecord,
  type GymExerciseDefinition,
  type GymRoutine,
  type GymState,
  type GymUnit,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import type { NativeGymPrefs } from "@/lib/gym/gym-native-preferences";
import { setType } from "@/lib/gym/gym-surface-helpers";
import styles from "./gym-surface.module.css";

export type GymView = "workout" | "routines" | "history" | "progress";

export const GYM_TABS: Array<{ id: GymView; label: string; icon: typeof Dumbbell }> = [
  { id: "workout", label: "Workout", icon: Dumbbell },
  { id: "routines", label: "Routines", icon: RotateCcw },
  { id: "history", label: "History", icon: History },
  { id: "progress", label: "Progress", icon: BarChart3 },
];

interface GymDashboardViewsProps {
  view: GymView;
  state: GymState;
  prefs: NativeGymPrefs;
  library: GymExerciseDefinition[];
  records: ExerciseRecord[];
  recentSeven: GymWorkoutLog[];
  recentThirty: GymWorkoutLog[];
  editingRoutineId: string | null;
  newRoutineName: string;
  bodyweightInput: string;
  expandedHistoryId: string | null;
  notificationStatus: "idle" | "granted" | "denied";
  locationStatus: string | null;
  locationSettingsEnabled: boolean;
  onViewChange(view: GymView): void;
  onStartQuickWorkout(): void;
  onStartRoutine(routine: GymRoutine): void;
  onRepeatWorkout(workout: GymWorkoutLog): void;
  onEditingRoutineId(id: string | null): void;
  onNewRoutineName(value: string): void;
  onAddRoutine(): void;
  onUpdateRoutine(id: string, patch: Partial<GymRoutine>): void;
  onRemoveRoutineExercise(routineId: string, exerciseId: string): void;
  onOpenRoutineExercisePicker(routineId: string): void;
  onDeleteRoutine(id: string): void;
  onExpandedHistoryId(id: string | null): void;
  onDeleteHistory(id: string): void;
  onSwitchUnit(unit: GymUnit): void;
  onBodyweightInput(value: string): void;
  onAddBodyweight(): void;
  onToggleRestAlerts(): void;
  onToggleKeepAwake(): void;
  onSetCurrentGymLocation(): void;
  onLocationRadius(radiusMeters: number): void;
}

export function GymDashboardViews({
  view,
  state,
  prefs,
  library,
  records,
  recentSeven,
  recentThirty,
  editingRoutineId,
  newRoutineName,
  bodyweightInput,
  expandedHistoryId,
  notificationStatus,
  locationStatus,
  locationSettingsEnabled,
  onViewChange,
  onStartQuickWorkout,
  onStartRoutine,
  onRepeatWorkout,
  onEditingRoutineId,
  onNewRoutineName,
  onAddRoutine,
  onUpdateRoutine,
  onRemoveRoutineExercise,
  onOpenRoutineExercisePicker,
  onDeleteRoutine,
  onExpandedHistoryId,
  onDeleteHistory,
  onSwitchUnit,
  onBodyweightInput,
  onAddBodyweight,
  onToggleRestAlerts,
  onToggleKeepAwake,
  onSetCurrentGymLocation,
  onLocationRadius,
}: GymDashboardViewsProps) {
  if (view === "workout") {
    return (
      <div className={styles.screen}>
        <button type="button" className={styles.quickWorkout} onClick={onStartQuickWorkout}>
          <span className={styles.bigIcon}><Plus size={22} aria-hidden="true" /></span>
          <span><strong>Quick workout</strong><small>Start empty</small></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>

        <section className={styles.nativeSection}>
          <div className={styles.sectionTitle}><strong>Routines</strong><button type="button" onClick={() => onViewChange("routines")}>Edit</button></div>
          <div className={styles.nativeList}>
            {state.routines.map((routine) => (
              <button type="button" className={styles.nativeRow} key={routine.id} onClick={() => onStartRoutine(routine)}>
                <span className={styles.rowIcon}><Dumbbell size={18} aria-hidden="true" /></span>
                <span className={styles.rowCopy}><strong>{routine.name}</strong><small>{routine.exerciseIds.length} exercises · {routine.restSeconds}s rest</small></span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>

        {state.history[0] && (
          <section className={styles.nativeSection}>
            <div className={styles.sectionTitle}><strong>Last workout</strong><button type="button" onClick={() => onViewChange("history")}>History</button></div>
            <button type="button" className={styles.lastWorkout} onClick={() => onRepeatWorkout(state.history[0])}>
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
    );
  }

  if (view === "routines") {
    return (
      <div className={styles.screen}>
        <div className={styles.createRoutineRow}>
          <input value={newRoutineName} placeholder="New routine" aria-label="New routine" onChange={(event) => onNewRoutineName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") onAddRoutine(); }} />
          <button type="button" onClick={onAddRoutine}><Plus size={18} aria-hidden="true" /></button>
        </div>

        <div className={styles.routineList}>
          {state.routines.map((routine) => {
            const editing = editingRoutineId === routine.id;
            const routineExercises = routine.exerciseIds
              .map((id) => library.find((exercise) => exercise.id === id))
              .filter((exercise): exercise is GymExerciseDefinition => Boolean(exercise));
            return (
              <article className={styles.routineCard} key={routine.id}>
                <button type="button" className={styles.routineSummary} onClick={() => onEditingRoutineId(editing ? null : routine.id)}>
                  <span><strong>{routine.name}</strong><small>{routine.exerciseIds.length} exercises · {routine.restSeconds}s</small></span>
                  <ChevronDown size={18} data-open={editing} aria-hidden="true" />
                </button>
                <div className={styles.routineActions}>
                  <button type="button" onClick={() => onStartRoutine(routine)}><Dumbbell size={15} aria-hidden="true" />Start</button>
                  <button type="button" onClick={() => onEditingRoutineId(editing ? null : routine.id)}><Settings2 size={15} aria-hidden="true" />Edit</button>
                </div>
                {editing && (
                  <div className={styles.routineEditor}>
                    <label><span>Name</span><input value={routine.name} onChange={(event) => onUpdateRoutine(routine.id, { name: event.target.value })} /></label>
                    <label><span>Rest</span><select value={routine.restSeconds} onChange={(event) => onUpdateRoutine(routine.id, { restSeconds: Number(event.target.value) })}><option value={60}>1:00</option><option value={90}>1:30</option><option value={120}>2:00</option><option value={180}>3:00</option></select></label>
                    <div className={styles.routineExercises}>
                      {routineExercises.map((exercise) => (
                        <div key={exercise.id}><strong>{exercise.name}</strong><button type="button" onClick={() => onRemoveRoutineExercise(routine.id, exercise.id)} aria-label={`Remove ${exercise.name}`}><X size={15} aria-hidden="true" /></button></div>
                      ))}
                    </div>
                    <button type="button" className={styles.addRoutineExercise} onClick={() => onOpenRoutineExercisePicker(routine.id)}><Plus size={16} aria-hidden="true" />Add exercise</button>
                    <button type="button" className={styles.deleteAction} onClick={() => onDeleteRoutine(routine.id)}><Trash2 size={15} aria-hidden="true" />Delete routine</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    );
  }

  if (view === "history") {
    return (
      <div className={styles.screen}>
        {state.history.length === 0 ? (
          <div className={styles.emptyState}><History size={25} aria-hidden="true" /><strong>No workouts yet</strong></div>
        ) : (
          <div className={styles.historyList}>
            {state.history.map((workout) => {
              const expanded = expandedHistoryId === workout.id;
              return (
                <article className={styles.historyCard} key={workout.id}>
                  <button type="button" className={styles.historySummary} onClick={() => onExpandedHistoryId(expanded ? null : workout.id)}>
                    <span><small>{formatGymDate(workout.endedAt)}</small><strong>{workout.name}</strong><em>{completedSetCount(workout)} sets · {formatWorkoutDuration(workoutDurationMinutes(workout))} · {Math.round(workoutVolume(workout)).toLocaleString()} {state.unit}</em></span>
                    <ChevronDown size={18} data-open={expanded} aria-hidden="true" />
                  </button>
                  {expanded && (
                    <div className={styles.historyDetails}>
                      {workout.exercises.map((exercise) => (
                        <div key={exercise.id}><strong>{exercise.name}</strong><span>{exercise.sets.filter((set) => set.completed).map((set) => `${setType(set) === "warmup" ? "W " : ""}${set.weight ?? 0} × ${set.reps ?? 0}`).join(" · ") || "—"}</span></div>
                      ))}
                      <div className={styles.historyActions}>
                        <button type="button" onClick={() => onRepeatWorkout(workout)}><RotateCcw size={15} aria-hidden="true" />Repeat</button>
                        <button type="button" onClick={() => onDeleteHistory(workout.id)}><Trash2 size={15} aria-hidden="true" />Delete</button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const latestWeights = state.bodyweight.slice(0, 8).reverse();
  const weightValues = latestWeights.map((entry) => entry.weight);
  const weightMin = weightValues.length ? Math.min(...weightValues) : 0;
  const weightMax = weightValues.length ? Math.max(...weightValues) : 0;
  const weightRange = Math.max(1, weightMax - weightMin);
  const latestWeight = state.bodyweight[0]?.weight;
  const thirtyDayVolume = recentThirty.reduce((total, workout) => total + workoutVolume(workout), 0);

  return (
    <div className={styles.screen}>
      <div className={styles.progressCards}>
        <div><strong>{recentSeven.length}</strong><span>7 days</span></div>
        <div><strong>{Math.round(thirtyDayVolume).toLocaleString()}</strong><span>30d volume</span></div>
        <div><strong>{records.length}</strong><span>PR lifts</span></div>
        <div><strong>{latestWeight ? `${latestWeight}` : "—"}</strong><span>Bodyweight {state.unit}</span></div>
      </div>

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}><strong>Bodyweight</strong><div className={styles.unitSwitch}><button type="button" data-active={state.unit === "lb"} onClick={() => onSwitchUnit("lb")}>lb</button><button type="button" data-active={state.unit === "kg"} onClick={() => onSwitchUnit("kg")}>kg</button></div></div>
        <div className={styles.weightEntry}><input inputMode="decimal" value={bodyweightInput} placeholder={`Weight (${state.unit})`} aria-label={`Weight in ${state.unit}`} onChange={(event) => onBodyweightInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") onAddBodyweight(); }} /><button type="button" onClick={onAddBodyweight}>Log</button></div>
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
          <button type="button" onClick={onToggleRestAlerts}>
            <span className={styles.rowIcon}>{prefs.restAlerts ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}</span>
            <span className={styles.rowCopy}><strong>Rest alerts</strong><small>{notificationStatus === "denied" ? "Permission unavailable" : prefs.restAlerts ? "On" : "Off"}</small></span>
            <span className={styles.switch} data-on={prefs.restAlerts}><i /></span>
          </button>
          <button type="button" onClick={onToggleKeepAwake}>
            <span className={styles.rowIcon}><Moon size={18} aria-hidden="true" /></span>
            <span className={styles.rowCopy}><strong>Keep screen awake</strong><small>{prefs.keepAwake ? "During workouts" : "Off"}</small></span>
            <span className={styles.switch} data-on={prefs.keepAwake}><i /></span>
          </button>
          {locationSettingsEnabled && (
            <>
              <button type="button" onClick={onSetCurrentGymLocation}>
                <span className={styles.rowIcon}><MapPin size={18} aria-hidden="true" /></span>
                <span className={styles.rowCopy}><strong>Gym location</strong><small>{locationStatus ?? (state.location ? "Saved" : "Not set")}</small></span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
              {state.location && (
                <label className={styles.settingSelect}>
                  <span>Auto-open radius</span>
                  <select value={state.location.radiusMeters} onChange={(event) => onLocationRadius(Number(event.target.value))}><option value={100}>100 m</option><option value={180}>180 m</option><option value={250}>250 m</option><option value={400}>400 m</option></select>
                </label>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
