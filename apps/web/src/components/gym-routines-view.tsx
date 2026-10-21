"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Dumbbell, Plus, Trash2, X } from "lucide-react";
import { EXERCISE_LIBRARY, JOEL_PROGRAM, type GymExerciseDefinition, type GymExerciseTarget, type GymRoutine, type GymState } from "@/lib/gym/gym-model";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

interface GymRoutinesViewProps {
  state: GymState;
  library: GymExerciseDefinition[];
  editingRoutineId: string | null;
  newRoutineName: string;
  importNotice: string | null;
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
  state, library, editingRoutineId, newRoutineName, importNotice,
  onStartRoutine, onEditingRoutineId, onNewRoutineName, onAddRoutine, onUpdateRoutine,
  onUpdateRoutineTarget, onMoveRoutine, onMoveRoutineExercise, onRemoveRoutineExercise,
  onOpenRoutineExercisePicker, onDeleteRoutine, onCopyJoelProgram,
}: GymRoutinesViewProps) {
  const [showJoel, setShowJoel] = useState(false);
  const names = new Map(EXERCISE_LIBRARY.map((exercise) => [exercise.id, exercise.name]));
  return (
    <div className={styles.screen}>
      {importNotice && <p className="gym-program-notice" role="status">{importNotice}</p>}
      <h2 className="gym-routines-heading">My routines</h2>
      <div className={styles.createRoutineRow}>
        <input value={newRoutineName} placeholder="New routine" aria-label="New routine"
          onChange={(event) => onNewRoutineName(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") onAddRoutine(); }} />
        <button type="button" onClick={onAddRoutine} aria-label="Create routine"><Plus size={18} aria-hidden="true" /></button>
      </div>
      <div className={styles.routineList}>
        {state.routines.length === 0 && <p className="gym-routines-empty">No routines yet. Create one above or copy a program below.</p>}
        {state.routines.map((routine, routineIndex) => {
          const editing = editingRoutineId === routine.id;
          const exercises = routine.exerciseIds.map((id) => library.find((exercise) => exercise.id === id))
            .filter((exercise): exercise is GymExerciseDefinition => Boolean(exercise));
          return <article className={styles.routineCard} key={routine.id}>
            <button type="button" className={styles.routineSummary} aria-expanded={editing}
              aria-label={`Edit ${routine.name} routine`} onClick={() => onEditingRoutineId(editing ? null : routine.id)}>
              <span><strong>{routine.name}</strong><small>{routine.exerciseIds.length} exercises</small></span>
              <ChevronDown size={18} data-open={editing} aria-hidden="true" />
            </button>
            <div className={styles.routineActions}>
              <button type="button" onClick={() => onStartRoutine(routine)}><Dumbbell size={15} aria-hidden="true" />Start workout</button>
            </div>
            {editing && <div className={styles.routineEditor}>
              <label><span>Name</span><input value={routine.name} onChange={(event) => onUpdateRoutine(routine.id, { name: event.target.value })} /></label>
              <div className="gym-routine-move">
                <button type="button" disabled={routineIndex === 0} onClick={() => onMoveRoutine(routine.id, -1)}><ArrowUp size={15} aria-hidden="true" /> Move earlier</button>
                <button type="button" disabled={routineIndex === state.routines.length - 1} onClick={() => onMoveRoutine(routine.id, 1)}><ArrowDown size={15} aria-hidden="true" /> Move later</button>
              </div>
              <div className={styles.routineExercises}>
                {exercises.map((exercise, index) => {
                  const target = routine.targets?.[exercise.id];
                  return <div key={exercise.id} className="gym-routine-exercise">
                    <div className="gym-routine-exercise-name">
                      <strong>{exercise.name}</strong>
                      <small>{target ? `${target.sets} × ${target.minReps}–${target.maxReps} reps` : "No target set"}</small>
                    </div>
                    <div className="gym-routine-exercise-buttons">
                      <button type="button" disabled={index === 0} aria-label={`Move ${exercise.name} up`}
                        onClick={() => onMoveRoutineExercise(routine.id, exercise.id, -1)}><ArrowUp size={16} aria-hidden="true" /></button>
                      <button type="button" disabled={index === exercises.length - 1} aria-label={`Move ${exercise.name} down`}
                        onClick={() => onMoveRoutineExercise(routine.id, exercise.id, 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                      <button type="button" aria-label={`Remove ${exercise.name}`}
                        onClick={() => onRemoveRoutineExercise(routine.id, exercise.id)}><X size={16} aria-hidden="true" /></button>
                    </div>
                    <div className="gym-routine-targets">
                      <label><span>Sets</span><input aria-label={`${exercise.name} sets`} type="number" inputMode="numeric"
                        min="1" max="12" value={target?.sets ?? 1}
                        onChange={(event) => onUpdateRoutineTarget(routine.id, exercise.id, "sets", Number(event.target.value))} /></label>
                      <label><span>Min reps</span><input aria-label={`${exercise.name} minimum reps`} type="number" inputMode="numeric"
                        min="1" max="100" value={target?.minReps ?? 8}
                        onChange={(event) => onUpdateRoutineTarget(routine.id, exercise.id, "minReps", Number(event.target.value))} /></label>
                      <label><span>Max reps</span><input aria-label={`${exercise.name} maximum reps`} type="number" inputMode="numeric"
                        min="1" max="100" value={target?.maxReps ?? 12}
                        onChange={(event) => onUpdateRoutineTarget(routine.id, exercise.id, "maxReps", Number(event.target.value))} /></label>
                    </div>
                  </div>;
                })}
              </div>
              <button type="button" className={styles.addRoutineExercise} onClick={() => onOpenRoutineExercisePicker(routine.id)}>
                <Plus size={16} aria-hidden="true" />Add exercise
              </button>
              <button type="button" className={styles.deleteAction} onClick={() => onDeleteRoutine(routine.id)}>
                <Trash2 size={15} aria-hidden="true" />Delete routine
              </button>
            </div>}
          </article>;
        })}
      </div>
      <section className="gym-program-browser" aria-label="Workout program library">
              <button type="button" className="gym-program-toggle" aria-expanded={showJoel}
                aria-controls="gym-joel-program" onClick={() => setShowJoel((current) => !current)}>
                <span><strong>Joel’s Push / Pull / Legs</strong><small>View the original 3-workout program and copy it to your Gym</small></span>
                <ChevronDown size={18} data-open={showJoel} aria-hidden="true" />
              </button>
              {showJoel && <div id="gym-joel-program" className="gym-program-content">
                <p className="gym-program-caption">Published reference, not Joel’s private workout history. Copies are independent and editable.</p>
                <button type="button" className="gym-program-copy-all" onClick={() => onCopyJoelProgram()}>
                  <Copy size={16} aria-hidden="true" /> Copy all 3 workouts to my Gym
                </button>
                {JOEL_PROGRAM.map((routine) => <article key={routine.id} className="gym-program-card">
                  <div className="gym-program-card-heading">
                    <strong>{routine.name}</strong>
                    <button type="button" onClick={() => onCopyJoelProgram(routine.id)}><Copy size={14} aria-hidden="true" /> Copy workout</button>
                  </div>
                  <ol className="gym-program-exercises">{routine.exerciseIds.map((id) => {
                    const target = routine.targets?.[id];
                    return <li key={id}><span>{names.get(id) ?? id}</span><strong>{target?.sets} × {target?.minReps}–{target?.maxReps}</strong></li>;
                  })}</ol>
                </article>)}
              </div>}
            </section>
    </div>
  );
}
