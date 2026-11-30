"use client";

import { ChevronDown, History, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  completedSetCount,
  formatGymDate,
  formatWorkoutDuration,
  workoutDurationMinutes,
  workoutVolume,
  type GymState,
  type GymUnit,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import { cardioDurationLabel, cardioMinutesInputValue, cardioSecondsFromMinutes, numberFromInput, setType } from "@/lib/gym/gym-surface-helpers";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { useProgressiveList } from "@/lib/hooks/use-progressive-list";

interface GymHistoryViewProps {
  state: GymState;
  expandedHistoryId: string | null;
  onExpandedHistoryId(id: string | null): void;
  onRepeatWorkout(workout: GymWorkoutLog): void;
  onDeleteHistory(id: string): void;
  onUpdateHistory(workout: GymWorkoutLog): void;
  deletedWorkout: GymWorkoutLog | null;
  onRestoreDeleted(): void;
  onExportGymBackup(): void;
  onImportGymBackup(file: File): Promise<void>;
  finishedWorkoutId: string | null;
  onUndoFinish(): void;
}

// History edits are local to one expanded workout. Keep summaries for every
// other workout out of that input's render path.
const GymHistorySummary = memo(function GymHistorySummary({ workout, unit, expanded, onExpandedHistoryId, onEdit, currentYear }: {
  workout: GymWorkoutLog;
  unit: GymUnit;
  expanded: boolean;
  onExpandedHistoryId(id: string | null): void;
  onEdit(workout: GymWorkoutLog): void;
  currentYear: number;
}) {
  const date = formatGymDate(workout.endedAt, currentYear);
  return <div className="gym-history-card-top">
    <button type="button" className={styles.historySummary} aria-expanded={expanded} onClick={() => onExpandedHistoryId(expanded ? null : workout.id)}>
      <span><small>{date}</small><strong>{workout.name}</strong><em>{completedSetCount(workout)} sets · {formatWorkoutDuration(workoutDurationMinutes(workout))} · {Math.round(workoutVolume(workout)).toLocaleString()} {unit}</em></span>
      <ChevronDown size={18} data-open={expanded} aria-hidden="true" />
    </button>
    <button type="button" className="gym-history-quick-edit" aria-label={`Edit ${workout.name} on ${date}`}
      onClick={() => onEdit(workout)}><Pencil size={18} aria-hidden="true" /><span>Edit</span></button>
  </div>;
});

export function GymHistoryView({
  state,
  expandedHistoryId,
  onExpandedHistoryId,
  onRepeatWorkout,
  onDeleteHistory,
  onUpdateHistory,
  deletedWorkout,
  onRestoreDeleted,
  onExportGymBackup,
  onImportGymBackup,
  finishedWorkoutId,
  onUndoFinish,
}: GymHistoryViewProps) {
  const currentYear = Number(useLocalDay().slice(0, 4));
  const expandedIndex = useMemo(() => expandedHistoryId === null ? -1 : state.history.findIndex(workout => workout.id === expandedHistoryId), [state.history, expandedHistoryId]);
  const visibleCount = useProgressiveList(state.history.length, expandedIndex + 1);
  const visibleHistory = useMemo(() => state.history.slice(0, visibleCount), [state.history, visibleCount]);
  const [editing, setEditing] = useState<GymWorkoutLog | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  // Keep partial values such as "2." on screen while a phone keyboard is open.
  // The history draft still stores numbers, so existing validation runs on save.
  const [numberDrafts, setNumberDrafts] = useState<Record<string, string>>({});
  const historyNumberInput = (
    key: string,
    value: number | null | undefined,
    label: string,
    mode: "decimal" | "numeric",
    onValueChange: (value: number | null) => void,
  ) => (
    <input
      aria-label={label}
      inputMode={mode}
      enterKeyHint="done"
      value={numberDrafts[key] ?? (value ?? "")}
      onFocus={(event) => {
        const text = event.currentTarget.value;
        setNumberDrafts((current) => ({ ...current, [key]: text }));
        event.currentTarget.select();
      }}
      onChange={(event) => {
        const text = event.currentTarget.value;
        setNumberDrafts((current) => ({ ...current, [key]: text }));
        onValueChange(numberFromInput(text));
      }}
      onBlur={() => setNumberDrafts((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      })}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
  const updateDraftSet = (exerciseId: string, setId: string, patch: Partial<GymWorkoutLog["exercises"][number]["sets"][number]>) => {
    setEditing((current) => current ? {
      ...current,
      exercises: current.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise, sets: exercise.sets.map((set) => set.id === setId ? { ...set, ...patch } : set),
      }),
    } : null);
  };
  const updateDraftCardio = (exerciseId: string, setId: string, patch: Partial<NonNullable<GymWorkoutLog["exercises"][number]["sets"][number]["cardio"]>>) => {
    setEditing((current) => current ? {
      ...current,
      exercises: current.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : {
        ...exercise,
        sets: exercise.sets.map((set) => set.id !== setId ? set : {
          ...set, cardio: { durationSeconds: null, distanceKm: null, ...set.cardio, ...patch },
        }),
      }),
    } : null);
  };

  const beginEditing = useCallback((workout: GymWorkoutLog) => {
    setEditError(null);
    setNumberDrafts({});
    setEditing({ ...workout, exercises: workout.exercises.map((exercise) => ({
      ...exercise, sets: exercise.sets.map((set) => ({ ...set, cardio: set.cardio ? { ...set.cardio } : undefined })),
    })) });
    onExpandedHistoryId(workout.id);
  }, [onExpandedHistoryId]);

  return (
    <div className={styles.screen}>
      <div className="gym-history-heading"><h2>Past workouts</h2><span>{state.history.length} sessions</span></div>
      {state.history.length === 0 && <div className={styles.emptyState}><History size={25} aria-hidden="true" /><strong>No workouts in this workspace yet</strong></div>}
      {deletedWorkout && (
        <div className="gym-undo-finish" role="status"><span>Workout deleted</span><button type="button" onClick={onRestoreDeleted}>Undo delete</button></div>
      )}
      {state.history.some((workout) => workout.id === finishedWorkoutId) && (
        <div className="gym-undo-finish" role="status"><span>Workout saved</span><button type="button" onClick={onUndoFinish}>Undo finish</button></div>
      )}
      <div className={styles.historyList}>
        {visibleHistory.map((workout) => {
          const expanded = expandedHistoryId === workout.id;
          return (
            <article className={styles.historyCard} key={workout.id}>
              <GymHistorySummary workout={workout} unit={state.unit} expanded={expanded} onExpandedHistoryId={onExpandedHistoryId} onEdit={beginEditing} currentYear={currentYear} />
              {expanded && (
                <div className={styles.historyDetails}>
                  {editing?.id === workout.id ? (
                    <form className="gym-history-editor" onSubmit={(event) => {
                      event.preventDefault();
                      if (!editing.name.trim()) return;
                      const invalid = editing.exercises.some((exercise) => exercise.sets.some((set) => set.completed
                        && (set.cardio
                          ? !set.cardio.durationSeconds || set.cardio.durationSeconds <= 0
                          : !set.reps || set.reps <= 0 || (set.weight !== null && set.weight < 0))));
                      if (invalid) { setEditError("Completed sets need a valid weight and reps, or a positive cardio duration."); return; }
                      setEditError(null);
                      onUpdateHistory({ ...editing, name: editing.name.trim() });
                      setEditing(null);
                    }}>
                      <label>Workout name<input aria-label="Edit workout name" required value={editing.name} onChange={(event) => setEditing((current) => current ? { ...current, name: event.target.value } : null)} /></label>
                      <label>Notes<textarea aria-label="Edit workout notes" value={editing.notes} onChange={(event) => setEditing((current) => current ? { ...current, notes: event.target.value } : null)} /></label>
                      {editing.exercises.map((exercise) => (
                        <section key={exercise.id} className="gym-history-edit-exercise">
                          <strong>{exercise.name}</strong>
                          {exercise.sets.map((set, index) => (
                            <div className="gym-history-edit-set" key={set.id}>
                              <span>Set {index + 1}</span>
                              {set.cardio ? (
                                <>
                                  <label>Minutes{historyNumberInput(
                                    `${exercise.id}:${set.id}:minutes`,
                                     cardioMinutesInputValue(set.cardio.durationSeconds),
                                    `${exercise.name} set ${index + 1} minutes`,
                                    "decimal",
                                     (minutes) => updateDraftCardio(exercise.id, set.id, { durationSeconds: cardioSecondsFromMinutes(minutes) }),
                                  )}</label>
                                  <label>Km{historyNumberInput(
                                    `${exercise.id}:${set.id}:distance`,
                                    set.cardio.distanceKm,
                                    `${exercise.name} set ${index + 1} distance`,
                                    "decimal",
                                    (distanceKm) => updateDraftCardio(exercise.id, set.id, { distanceKm }),
                                  )}</label>
                                  <label>Incline %{historyNumberInput(
                                    `${exercise.id}:${set.id}:incline`,
                                    set.cardio.inclinePercent,
                                    `${exercise.name} set ${index + 1} incline`,
                                    "decimal",
                                    (inclinePercent) => updateDraftCardio(exercise.id, set.id, { inclinePercent }),
                                  )}</label>
                                  <label>Calories{historyNumberInput(
                                    `${exercise.id}:${set.id}:calories`,
                                    set.cardio.calories,
                                    `${exercise.name} set ${index + 1} calories`,
                                    "numeric",
                                    (calories) => updateDraftCardio(exercise.id, set.id, { calories }),
                                  )}</label>
                                </>
                              ) : (
                                <>
                                  <label>{state.unit}{historyNumberInput(
                                    `${exercise.id}:${set.id}:weight`,
                                    set.weight,
                                    `${exercise.name} set ${index + 1} weight`,
                                    "decimal",
                                    (weight) => updateDraftSet(exercise.id, set.id, { weight }),
                                  )}</label>
                                  <label>Reps{historyNumberInput(
                                    `${exercise.id}:${set.id}:reps`,
                                    set.reps,
                                    `${exercise.name} set ${index + 1} reps`,
                                    "numeric",
                                    (reps) => updateDraftSet(exercise.id, set.id, { reps }),
                                  )}</label>
                                </>
                              )}
                              <label className="gym-history-set-toggle"><input type="checkbox" checked={set.completed} onChange={(event) => updateDraftSet(exercise.id, set.id, { completed: event.target.checked })} />Done</label>
                            </div>
                          ))}
                        </section>
                      ))}
                      {editError && <div role="alert" className="gym-session-warning">{editError}</div>}
                      <div className="gym-history-edit-actions">
                        <button type="button" onClick={() => setEditing(null)}>Cancel</button>
                        <button type="submit">Save changes</button>
                      </div>
                    </form>
                  ) : (
                    <>
                      {Boolean(workout.notes.trim()) && <p className="gym-history-saved-note"><strong>Workout note:</strong> {workout.notes}</p>}
                      {workout.exercises.map((exercise) => (
                        <div key={exercise.id}><strong>{exercise.name}</strong><span>{exercise.sets.filter((set) => set.completed).map((set) => set.cardio?.durationSeconds
                          ? `${cardioDurationLabel(set.cardio.durationSeconds)}${set.cardio.distanceKm ? ` · ${set.cardio.distanceKm} km` : ""}`
                          : `${setType(set) === "warmup" ? "W " : ""}${set.weight ?? 0} × ${set.reps ?? 0}`).join(" · ") || "—"}</span>
                          {Boolean(exercise.notes.trim()) && <p className="gym-history-saved-note"><strong>Note:</strong> {exercise.notes}</p>}
                        </div>
                      ))}
                      <div className={styles.historyActions}>
                        <button type="button" onClick={() => onRepeatWorkout(workout)}><RotateCcw size={15} aria-hidden="true" />Repeat</button>
                        <button type="button" onClick={() => onDeleteHistory(workout.id)}><Trash2 size={15} aria-hidden="true" />Delete</button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <details className="gym-history-recovery">
        <summary>Backup and recovery</summary>
        <div className="gym-recovery-tools">
          <div><strong>Missing a workout?</strong><p>Sessions are saved under the selected profile and workspace. On the device that has Joel&apos;s session, open Joel&apos;s Gym History and export a backup. Import it here while Joel is selected. Existing workouts are retained.</p></div>
          <div className="gym-recovery-actions">
            <button type="button" onClick={onExportGymBackup}>Export Gym backup</button>
            <input ref={importRef} type="file" accept=".json,application/json" aria-label="Import a Gym backup file" hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void onImportGymBackup(file);
              event.currentTarget.value = "";
            }} />
            <button type="button" onClick={() => importRef.current?.click()}>Import backup</button>
          </div>
        </div>
      </details>
    </div>
  );
}
