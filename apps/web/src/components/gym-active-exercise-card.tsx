"use client";

import { Calculator, Check, Link2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import type {
  GymSet,
  GymUnit,
  GymWorkoutExercise,
  GymWorkoutLog,
} from "@/lib/gym/gym-model";
import {
  numberFromInput,
  previousSetLabel,
  setBadge,
  setType,
  setTypeName,
} from "@/lib/gym/gym-surface-helpers";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

interface GymActiveExerciseCardProps {
  exercise: GymWorkoutExercise;
  exerciseIndex: number;
  groupLabel: string | null;
  muscleLabel: string;
  unit: GymUnit;
  history: GymWorkoutLog[];
  swipeOffsets: Record<string, number>;
  focusedSetId: string | null;
  weightStep: number;
  onOpenActions(exerciseId: string): void;
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>, exerciseId: string, setId: string, setIndex: number): void;
  onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerFinish(event: ReactPointerEvent<HTMLDivElement>): void;
  onCycleSetType(exerciseId: string, setId: string): void;
  onFillPrevious(exerciseId: string, setId: string, setIndex: number): void;
  onRegisterInput(setId: string, field: "weight" | "reps", node: HTMLInputElement | null): void;
  onFocusSet(setId: string, setIndex: number): void;
  onUpdateSet(exerciseId: string, setId: string, patch: Partial<GymSet>): void;
  onInputKey(
    event: ReactKeyboardEvent<HTMLInputElement>,
    exerciseId: string,
    setId: string,
    setIndex: number,
    field: "weight" | "reps",
    lastSet: boolean,
  ): void;
  onCompleteSet(exerciseId: string, setId: string, setIndex: number): void;
  onAdjustWeight(exerciseId: string, setId: string, delta: number): void;
  onOpenPlate(exerciseId: string, setId: string): void;
  onAddSet(exerciseId: string): void;
  onNotesChange(notes: string): void;
}

export function GymActiveExerciseCard({
  exercise,
  exerciseIndex,
  groupLabel,
  muscleLabel,
  unit,
  history,
  swipeOffsets,
  focusedSetId,
  weightStep,
  onOpenActions,
  onPointerDown,
  onPointerMove,
  onPointerFinish,
  onCycleSetType,
  onFillPrevious,
  onRegisterInput,
  onFocusSet,
  onUpdateSet,
  onInputKey,
  onCompleteSet,
  onAdjustWeight,
  onOpenPlate,
  onAddSet,
  onNotesChange,
}: GymActiveExerciseCardProps) {
  return (
    <article id={`gym-session-${exercise.id}`} className={styles.exerciseCard} data-superset={Boolean(exercise.supersetGroup)} data-finished={exercise.sets.every((set) => set.completed)}>
      {groupLabel && <div className={styles.supersetTag}><Link2 size={12} />{groupLabel}</div>}
      <header className={styles.exerciseHeader}>
        <div>
          <span>{exerciseIndex + 1}</span>
          <div>
            <strong>{exercise.name}</strong>
            <small>{muscleLabel}</small>
          </div>
        </div>
        <button type="button" onClick={() => onOpenActions(exercise.id)} aria-label={`${exercise.name} actions`}><MoreHorizontal size={18} aria-hidden="true" /></button>
      </header>

      <div className={styles.setHeader} aria-hidden="true">
        <span>Set</span><span>Previous</span><span>{unit}</span><span>Reps</span><span />
      </div>

      <div className={styles.setList}>
        {exercise.sets.map((set, setIndex) => {
          const offset = swipeOffsets[set.id] ?? 0;
          const isFocused = focusedSetId === set.id;
          const type = setType(set);
          return (
            <div className={styles.setShell} key={set.id} data-complete={set.completed} data-set-type={type}>
              <div className={styles.swipeBehind} aria-hidden="true"><span><Check size={15} />Done</span><span><Trash2 size={15} />Delete</span></div>
              <div
                className={styles.setRow}
                data-complete={set.completed}
                style={{ transform: `translate3d(${offset}px, 0, 0)` }}
                onPointerDown={(event) => onPointerDown(event, exercise.id, set.id, setIndex)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerFinish}
                onPointerCancel={onPointerFinish}
              >
                <button type="button" className={styles.setNumber} data-set-type={type} title={setTypeName(type)} onClick={() => onCycleSetType(exercise.id, set.id)} aria-label={`${setTypeName(type)}. Tap to change type`}>{setBadge(set, setIndex)}</button>
                <button type="button" className={styles.previous} onClick={() => onFillPrevious(exercise.id, set.id, setIndex)} aria-label="Copy previous set">{previousSetLabel(history, exercise.exerciseId, setIndex)}</button>
                <input
                  ref={(node) => onRegisterInput(set.id, "weight", node)}
                  aria-label={`${exercise.name} set ${setIndex + 1} weight`}
                  inputMode="decimal"
                  enterKeyHint="next"
                  value={set.weight ?? ""}
                  placeholder="0"
                  onFocus={(event) => { onFocusSet(set.id, setIndex); event.currentTarget.select(); }}
                  onChange={(event) => onUpdateSet(exercise.id, set.id, { weight: numberFromInput(event.target.value) })}
                  onKeyDown={(event) => onInputKey(event, exercise.id, set.id, setIndex, "weight", setIndex === exercise.sets.length - 1)}
                />
                <input
                  ref={(node) => onRegisterInput(set.id, "reps", node)}
                  aria-label={`${exercise.name} set ${setIndex + 1} reps`}
                  inputMode="numeric"
                  enterKeyHint={setIndex < exercise.sets.length - 1 ? "next" : "done"}
                  value={set.reps ?? ""}
                  placeholder="0"
                  onFocus={(event) => { onFocusSet(set.id, setIndex); event.currentTarget.select(); }}
                  onChange={(event) => onUpdateSet(exercise.id, set.id, { reps: numberFromInput(event.target.value) })}
                  onKeyDown={(event) => onInputKey(event, exercise.id, set.id, setIndex, "reps", setIndex === exercise.sets.length - 1)}
                />
                <button type="button" className={styles.completeSet} data-complete={set.completed} onClick={() => onCompleteSet(exercise.id, set.id, setIndex)} aria-label={`${exercise.name}, set ${setIndex + 1}: ${set.completed ? "mark incomplete" : "complete set"}`} aria-pressed={set.completed}><Check size={17} aria-hidden="true" /></button>
              </div>

              {isFocused && (
                <div className={styles.quickSetTools}>
                  <button type="button" onClick={() => onAdjustWeight(exercise.id, set.id, -weightStep)}>−{weightStep}</button>
                  <button type="button" onClick={() => onFillPrevious(exercise.id, set.id, setIndex)}>Previous</button>
                  <button type="button" onClick={() => onAdjustWeight(exercise.id, set.id, weightStep)}>+{weightStep}</button>
                  <button type="button" onClick={() => onOpenPlate(exercise.id, set.id)}><Calculator size={14} />Plates</button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button type="button" className={styles.addSet} onClick={() => onAddSet(exercise.id)}><Plus size={15} aria-hidden="true" />Add set</button>
      <details className={styles.exerciseNotes}>
        <summary>Notes</summary>
        <textarea value={exercise.notes} placeholder="Add note" onChange={(event) => onNotesChange(event.target.value)} />
      </details>
    </article>
  );
}
