"use client";

import { ArrowDown, ArrowLeft, ArrowUp, ChevronRight, Copy, Dumbbell, Pencil, Plus, Trash2, X } from "lucide-react";
import { EXERCISE_LIBRARY, JOEL_PROGRAM, type GymExerciseDefinition, type GymExerciseTarget, type GymRoutine, type GymState } from "@/lib/gym/gym-model";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { useState } from "react";

// Keep numeric edits stable on mobile: committing each keystroke used to
// replace an emptied field with 1 and auto-adjust the paired rep limit.
function GymRoutineTargetInput({
  label,
  value,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  max: number;
  onCommit(value: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft !== null && draft.trim() !== "") {
      const parsed = Number(draft);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        onCommit(Math.min(max, parsed));
      }
    }
    setDraft(null);
  };

  return (
    <input
      aria-label={label}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      value={draft ?? String(value)}
      onFocus={(event) => {
        setDraft(event.currentTarget.value);
        event.currentTarget.select();
      }}
      onChange={(event) => {
        const next = event.currentTarget.value;
        if (/^\d*$/.test(next)) setDraft(next);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export type GymRoutinePanel = "mine" | "joel";

interface GymRoutinesViewProps {
  state: GymState;
  library: GymExerciseDefinition[];
  editingRoutineId: string | null;
  panel: GymRoutinePanel;
  onPanelChange(panel: GymRoutinePanel): void;
  newRoutineName: string;
  importNotice: string | null;
  saveFailed: boolean;
  onStartRoutine(routine: GymRoutine): void;
  onEditingRoutineId(id: string | null): void;
  onNewRoutineName(value: string): void;
  onAddRoutine(): void;
  onUpdateRoutine(id: string, patch: Partial<GymRoutine>): void;
  onUpdateRoutineTarget(routineId: string, exerciseId: string, field: keyof GymExerciseTarget, value: number): void;
  onMoveRoutine(routineId: string, direction: -1 | 1): void;
  onMoveRoutineExercise(routineId: string, exerciseId: string, direction: -1 | 1): void;
  onRemoveRoutineExercise(routineId: string, exerciseId: string): void;
  onOpenRoutineExercisePicker(routineId: string): void;
  onDeleteRoutine(id: string): void;
  onCopyJoelProgram(routineId?: string): void;
}

export function GymRoutinesView({
  state, library, editingRoutineId, panel, onPanelChange, newRoutineName, importNotice, saveFailed,
  onStartRoutine, onEditingRoutineId, onNewRoutineName, onAddRoutine, onUpdateRoutine,
  onUpdateRoutineTarget, onMoveRoutine, onMoveRoutineExercise, onRemoveRoutineExercise,
  onOpenRoutineExercisePicker, onDeleteRoutine, onCopyJoelProgram,
}: GymRoutinesViewProps) {
  const names = new Map([...EXERCISE_LIBRARY, ...library].map((exercise) => [exercise.id, exercise.name]));
  const editing = state.routines.find((routine) => routine.id === editingRoutineId);
  const editingIndex = editing ? state.routines.findIndex((routine) => routine.id === editing.id) : -1;

  if (editing) {
    const exercises = editing.exerciseIds.map((id) => library.find((exercise) => exercise.id === id))
      .filter((exercise): exercise is GymExerciseDefinition => Boolean(exercise));
    return (
      <div className={`${styles.screen} gym-routine-detail-screen`}>
        <div className="gym-routine-detail-toolbar">
          <button type="button" onClick={() => onEditingRoutineId(null)}><ArrowLeft size={18} aria-hidden="true" /> Workouts</button>
          <span role={saveFailed ? "alert" : undefined}>{saveFailed ? "Changes not saved" : "Changes save automatically"}</span>
          <button type="button" className="gym-routine-detail-done" onClick={() => onEditingRoutineId(null)}>Done</button>
        </div>
        <div className="gym-routine-detail-heading">
          <span className="gym-home-kicker">Edit workout</span>
          <label>
            <span>Workout name</span>
            <input aria-label="Workout name" value={editing.name} onChange={(event) => onUpdateRoutine(editing.id, { name: event.target.value })} />
          </label>
          <p>{editing.exerciseIds.length} exercises · Set your targets and exercise order</p>
        </div>
        <section className="gym-routine-detail-section" aria-label="Edit routine exercises">
          <div className="gym-routine-detail-section-title">
            <h3>Exercises</h3>
          </div>
          {exercises.length === 0 && <p className="gym-routines-empty">This workout is empty. Add your first exercise to build it.</p>}
          <div className={styles.routineExercises}>
            {exercises.map((exercise, index) => {
              const target = editing.targets?.[exercise.id];
              return (
                <div key={exercise.id} className="gym-routine-exercise">
                  <div className="gym-routine-exercise-name">
                    <strong>{index + 1}. {exercise.name}</strong>
                    <small>{exercise.muscle} · {exercise.equipment}</small>
                  </div>
                  <div className="gym-routine-exercise-buttons">
                    <button type="button" disabled={index === 0} aria-label={`Move ${exercise.name} up`}
                      onClick={() => onMoveRoutineExercise(editing.id, exercise.id, -1)}><ArrowUp size={17} aria-hidden="true" /></button>
                    <button type="button" disabled={index === exercises.length - 1} aria-label={`Move ${exercise.name} down`}
                      onClick={() => onMoveRoutineExercise(editing.id, exercise.id, 1)}><ArrowDown size={17} aria-hidden="true" /></button>
                    <button type="button" aria-label={`Remove ${exercise.name}`}
                      onClick={() => onRemoveRoutineExercise(editing.id, exercise.id)}><X size={17} aria-hidden="true" /></button>
                  </div>
                  <div className="gym-routine-targets">
                    <label><span>Sets</span><GymRoutineTargetInput label={`${exercise.name} sets`} value={target?.sets ?? 1} max={12}
                      onCommit={(value) => onUpdateRoutineTarget(editing.id, exercise.id, "sets", value)} /></label>
                    <label><span>Min reps</span><GymRoutineTargetInput label={`${exercise.name} minimum reps`} value={target?.minReps ?? 8} max={100}
                      onCommit={(value) => onUpdateRoutineTarget(editing.id, exercise.id, "minReps", value)} /></label>
                    <label><span>Max reps</span><GymRoutineTargetInput label={`${exercise.name} maximum reps`} value={target?.maxReps ?? 12} max={100}
                      onCommit={(value) => onUpdateRoutineTarget(editing.id, exercise.id, "maxReps", value)} /></label>
                  </div>
                </div>
              );
            })}
          </div>
          <button type="button" className={styles.addRoutineExercise} onClick={() => onOpenRoutineExercisePicker(editing.id)}>
            <Plus size={17} aria-hidden="true" /> Add exercise
          </button>
        </section>
        <div className="gym-routine-detail-footer">
          <button type="button" className="gym-routine-detail-start" onClick={() => onStartRoutine(editing)}><Dumbbell size={18} aria-hidden="true" /> Start workout</button>
          <div className="gym-routine-move">
            <button type="button" disabled={editingIndex === 0} onClick={() => onMoveRoutine(editing.id, -1)}><ArrowUp size={16} aria-hidden="true" /> Earlier</button>
            <button type="button" disabled={editingIndex === state.routines.length - 1} onClick={() => onMoveRoutine(editing.id, 1)}><ArrowDown size={16} aria-hidden="true" /> Later</button>
          </div>
          <button type="button" className={styles.deleteAction} onClick={() => onDeleteRoutine(editing.id)}><Trash2 size={16} aria-hidden="true" /> Delete workout</button>
        </div>
      </div>
    );
  }

  return (
    <div className={`${styles.screen} gym-programs-screen`}>
      <div className="lifeos-segmented gym-library-switch" role="group" aria-label="Workout library">
        <button type="button" aria-pressed={panel === "mine"} onClick={() => onPanelChange("mine")}>My workouts</button>
        <button type="button" aria-pressed={panel === "joel"} onClick={() => onPanelChange("joel")}>Joel&apos;s program</button>
      </div>
      {importNotice && <p className="gym-program-notice" role="status">{importNotice}</p>}

      {panel === "mine" ? (
        <>
          <div className="gym-programs-title">
            <div><h2 className="gym-routines-heading">My routines</h2><p>Choose a workout or edit your plan.</p></div>
            <span>{state.routines.length} workouts</span>
          </div>
          <form className={styles.createRoutineRow} onSubmit={(event) => { event.preventDefault(); onAddRoutine(); }}>
            <input value={newRoutineName} placeholder="Name a new workout" aria-label="New routine" onChange={(event) => onNewRoutineName(event.target.value)} />
            <button type="submit" aria-label="Create routine" disabled={!newRoutineName.trim()}><Plus size={20} aria-hidden="true" /></button>
          </form>
          <div className={styles.routineList}>
            {state.routines.length === 0 && <div className="gym-programs-empty"><Dumbbell size={22} aria-hidden="true" /><strong>No workouts yet</strong><p>Create one above or copy Joel&apos;s workouts to get started.</p><button type="button" onClick={() => onPanelChange("joel")}>Browse Joel&apos;s program <ChevronRight size={17} aria-hidden="true" /></button></div>}
            {state.routines.map((routine) => (
              <article className={`${styles.routineCard} gym-programs-routine-card`} key={routine.id}>
                <div className="gym-programs-routine-top">
                  <span className="gym-programs-routine-icon"><Dumbbell size={19} aria-hidden="true" /></span>
                  <div><strong>{routine.name || "Untitled workout"}</strong><small>{routine.exerciseIds.length} exercises</small></div>
                </div>
                <div className="gym-programs-routine-preview">{routine.exerciseIds.slice(0, 3).map((id) => names.get(id) ?? id).join(" · ") || "Add exercises to build this workout"}{routine.exerciseIds.length > 3 ? ` · +${routine.exerciseIds.length - 3} more` : ""}</div>
                <div className="gym-programs-routine-actions">
                  <button type="button" className="gym-programs-start" onClick={() => onStartRoutine(routine)}><Dumbbell size={16} aria-hidden="true" /> Start workout</button>
                  <button type="button" onClick={() => onEditingRoutineId(routine.id)}><Pencil size={16} aria-hidden="true" /> Edit</button>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : (
        <section className="gym-program-browser" aria-label="Workout program library">
          <div className="gym-program-library-heading">
            <span className="gym-home-kicker">Program library</span>
            <h2>Joel&apos;s Push / Pull / Legs</h2>
            <p>View Joel&apos;s published three-workout template. These are not his private training logs or later edits.</p>
            <button type="button" className="gym-program-copy-all" onClick={() => onCopyJoelProgram()}><Copy size={17} aria-hidden="true" /> Copy all three to my workouts</button>
          </div>
          <div className="gym-program-content">
            {JOEL_PROGRAM.map((routine, index) => (
              <article key={routine.id} className="gym-program-card">
                <div className="gym-program-card-heading">
                  <span className="gym-program-order">0{index + 1}</span>
                  <div><strong>{routine.name}</strong><small>{routine.exerciseIds.length} exercises</small></div>
                  <button type="button" onClick={() => onCopyJoelProgram(routine.id)}><Copy size={16} aria-hidden="true" /> Copy</button>
                </div>
                <ol className="gym-program-exercises">{routine.exerciseIds.map((id) => {
                  const target = routine.targets?.[id];
                  return <li key={id}><span>{names.get(id) ?? id}</span><strong>{target ? `${target.sets} × ${target.minReps}–${target.maxReps}` : "—"}</strong></li>;
                })}</ol>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
