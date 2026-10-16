"use client";

import { ChevronDown, Dumbbell, Plus, Settings2, Trash2, X } from "lucide-react";
import type { GymExerciseDefinition, GymRoutine, GymState } from "@/lib/gym/gym-model";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

interface GymRoutinesViewProps {
  state: GymState;
  library: GymExerciseDefinition[];
  editingRoutineId: string | null;
  newRoutineName: string;
  onStartRoutine(routine: GymRoutine): void;
  onEditingRoutineId(id: string | null): void;
  onNewRoutineName(value: string): void;
  onAddRoutine(): void;
  onUpdateRoutine(id: string, patch: Partial<GymRoutine>): void;
  onRemoveRoutineExercise(routineId: string, exerciseId: string): void;
  onOpenRoutineExercisePicker(routineId: string): void;
  onDeleteRoutine(id: string): void;
}

export function GymRoutinesView({
  state,
  library,
  editingRoutineId,
  newRoutineName,
  onStartRoutine,
  onEditingRoutineId,
  onNewRoutineName,
  onAddRoutine,
  onUpdateRoutine,
  onRemoveRoutineExercise,
  onOpenRoutineExercisePicker,
  onDeleteRoutine,
}: GymRoutinesViewProps) {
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
