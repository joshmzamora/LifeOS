"use client";

import { Check, ChevronRight, GalleryHorizontal, Plus, Trash2, Trophy, Weight, X } from "lucide-react";
import type {
  ActiveGymWorkout,
  GymExerciseDefinition,
  GymSet,
  GymState,
} from "@/lib/gym/gym-model";
import {
  completedSetCount,
  formatWorkoutDuration,
  workoutDurationMinutes,
  workoutVolume,
  isCardioWorkoutExercise,
} from "@/lib/gym/gym-model";
import { supersetLabel } from "@/lib/gym/gym-surface-helpers";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { GymActiveExerciseCard } from "@/components/gym-active-exercise-card";
import { GymExerciseActionSheet, GymExercisePicker, GymPlateCalculator } from "@/components/gym-overlays";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";

type PlateCalc = { exerciseId: string; setId: string; target: number; bar: number };

interface GymActiveWorkoutViewProps {
  active: ActiveGymWorkout;
  state: GymState;
  clock: number;
  prToast: string | null;
  warning: string | null;
  saveFailed: boolean;
  deletedSet: boolean;
  onUndoDeleteSet(): void;
  syncConflict: boolean;
  onResolveSyncConflict(): void;
  recovering: boolean;
  recoveryStatus: string | null;
  library: GymExerciseDefinition[];
  swipeOffsets: Record<string, number>;
  focusedSetId: string | null;
  weightStep: number;
  onClose(): void;
  /** Back to one exercise at a time. */
  onFocus?(): void;
  onRename(name: string): void;
  onFinish(): void;
  onDiscard(): void;
  onOpenActions(exerciseId: string): void;
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>, exerciseId: string, setId: string, setIndex: number): void;
  onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerFinish(event: ReactPointerEvent<HTMLDivElement>): void;
  onCycleSetType(exerciseId: string, setId: string): void;
  onFillPrevious(exerciseId: string, setId: string, setIndex: number): void;
  onRegisterInput(setId: string, field: "weight" | "reps" | "duration", node: HTMLInputElement | null): void;
  onFocusSet(exerciseId: string, setId: string, setIndex: number): void;
  onUpdateSet(exerciseId: string, setId: string, patch: Partial<GymSet>): void;
  onInputKey(event: ReactKeyboardEvent<HTMLInputElement>, exerciseId: string, setId: string, setIndex: number, field: "weight" | "reps" | "duration", lastSet: boolean): void;
  onCompleteSet(exerciseId: string, setId: string, setIndex: number): void;
  onAdjustWeight(exerciseId: string, setId: string, delta: number): void;
  onOpenPlate(exerciseId: string, setId: string): void;
  onAddSet(exerciseId: string): void;
  onExerciseNotes(exerciseId: string, notes: string): void;
  onAddExercise(): void;
  onWorkoutNotes(notes: string): void;
  exerciseTarget: boolean;
  exerciseQuery: string;
  filteredExercises: GymExerciseDefinition[];
  onExerciseQuery(value: string): void;
  onCloseExercisePicker(): void;
  onSelectExercise(exercise: GymExerciseDefinition): void;
  onCreateExercise(): void;
  exerciseMenuId: string | null;
  onCloseExerciseMenu(): void;
  onMoveExercise(exerciseId: string, direction: -1 | 1): void;
  onToggleSuperset(exerciseId: string): void;
  onOpenPlateForExercise(exerciseId: string): void;
  onRemoveExercise(exerciseId: string): void;
  plateCalc: PlateCalc | null;
  onPlateTarget(value: number): void;
  onPlateBar(value: number): void;
  onClosePlate(): void;
  onUsePlate(): void;
}

export function GymActiveWorkoutView({
  active,
  state,
  clock,
  prToast,
  warning,
  saveFailed,
  deletedSet,
  onUndoDeleteSet,
  syncConflict,
  onResolveSyncConflict,
  recovering,
  recoveryStatus,
  library,
  swipeOffsets,
  focusedSetId,
  weightStep,
  onClose,
  onFocus,
  onRename,
  onFinish,
  onDiscard,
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
  onExerciseNotes,
  onAddExercise,
  onWorkoutNotes,
  exerciseTarget,
  exerciseQuery,
  filteredExercises,
  onExerciseQuery,
  onCloseExercisePicker,
  onSelectExercise,
  onCreateExercise,
  exerciseMenuId,
  onCloseExerciseMenu,
  onMoveExercise,
  onToggleSuperset,
  onOpenPlateForExercise,
  onRemoveExercise,
  plateCalc,
  onPlateTarget,
  onPlateBar,
  onClosePlate,
  onUsePlate,
}: GymActiveWorkoutViewProps) {
  const simple = usePreferences().gymLayout === "simple";
  const completedSets = completedSetCount(active);
  const totalSets = active.exercises.reduce((count, exercise) => count + exercise.sets.length, 0);
  const nextExercise = active.exercises.find((exercise) => exercise.sets.some((set) => !set.completed));
  const finished = active.exercises.filter(exercise => exercise.sets.length && exercise.sets.every(set => set.completed)).length;
  function jumpToExercise(id: string) {
    document.getElementById(`gym-session-${id}`)?.scrollIntoView({ behavior: "auto", block: "start" });
  }

  return (
    <section className={styles.shell} aria-label="Active workout" data-lifeos-haptic="manual">
      <header className={styles.sessionTopBar}>
        <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Close Gym"><X size={20} aria-hidden="true" /></button>
        <div className={styles.sessionTitle}>
          <input aria-label="Workout name" value={active.name} onChange={(event) => onRename(event.target.value)} />
          <span>Active · {formatWorkoutDuration(workoutDurationMinutes(active, clock))}</span>
        </div>
        {onFocus && <button type="button" className={styles.iconButton} onClick={onFocus} aria-label="One at a time"><GalleryHorizontal size={20} aria-hidden="true" /></button>}
        <button type="button" className={styles.finishTop} onClick={onFinish}>Finish workout</button>
      </header>

      <main className={styles.sessionScroll} data-resting={Boolean(active.restEndsAt)}>
        {(warning || saveFailed) && <div className="gym-session-warning" role="alert">{saveFailed ? "Gym changes are not saved on this device. Check available storage before leaving." : warning}{syncConflict && <button type="button" disabled={recovering} onClick={onResolveSyncConflict}>{recovering ? "Merging…" : "Merge histories"}</button>}</div>}
        {recoveryStatus && <div className="gym-session-warning" role="status">{recoveryStatus}</div>}
        {deletedSet && <div className="gym-undo-finish" role="status"><span>Set removed</span><button type="button" onClick={onUndoDeleteSet}>Undo set deletion</button></div>}
        <section className="gym-session-overview" aria-label="Workout progress">
          <div className="gym-session-overview-head">
            <div className="gym-session-overview-copy">
              <strong>{totalSets === 0 ? "Ready to build your workout" : `${completedSets} / ${totalSets} sets`}
                {totalSets > 0 && !simple && <span className="gym-session-progress-percent">{Math.round((completedSets / totalSets) * 100)}%</span>}
              </strong>
              <span>{active.exercises.length} exercises · {totalSets > 0 && completedSets === totalSets ? "Ready to finish" : "Keep going"}</span>
            </div>
            {nextExercise && (
              <button type="button" className="gym-session-next" onClick={() => jumpToExercise(nextExercise.id)}>
                <span>Next: {nextExercise.name}</span><ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <progress max={Math.max(1, totalSets)} value={completedSets} aria-label="Workout set progress" />
          {active.exercises.length > 1 && !simple && (
            <details className="gym-jump">
              <summary>Jump to exercise <span>{finished}/{active.exercises.length} done <ChevronRight size={15} aria-hidden /></span></summary>
              {active.exercises.map((exercise, index) => {
                const done = exercise.sets.filter(set => set.completed).length;
                const complete = done > 0 && done === exercise.sets.length;
                return <button type="button" key={exercise.id} data-complete={complete || undefined}
                  onClick={event => {
                    const list = event.currentTarget.closest("details");
                    if (list) list.open = false;
                    jumpToExercise(exercise.id);
                  }}>
                  <b>{complete ? <Check size={16} aria-label="Completed" /> : index + 1}</b>
                  {exercise.name}<span>{done}/{exercise.sets.length} sets</span>
                </button>;
              })}
            </details>
          )}
        </section>
        <div className={styles.sessionMeta}>
          {!simple && <span><Weight size={14} aria-hidden="true" />{Math.round(workoutVolume(active)).toLocaleString()} {state.unit}</span>}
          <span className={styles.swipeHint}>Tap ✓ to log a set</span>
          <button type="button" onClick={onDiscard}><Trash2 size={14} aria-hidden="true" />Discard</button>
        </div>

        <div className={styles.exerciseStack}>
          {active.exercises.map((exercise, exerciseIndex) => {
            const definition = library.find((item) => item.id === exercise.exerciseId);
            return (
              <GymActiveExerciseCard
                key={exercise.id}
                exercise={exercise}
                exerciseIndex={exerciseIndex}
                groupLabel={supersetLabel(active, exercise.supersetGroup)}
                muscleLabel={definition?.muscle ?? "Exercise"}
                isCardio={isCardioWorkoutExercise(exercise, definition)}
                unit={state.unit}
                history={state.history}
                swipeOffsets={swipeOffsets}
                focusedSetId={focusedSetId}
                weightStep={weightStep}
                onOpenActions={onOpenActions}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerFinish={onPointerFinish}
                onCycleSetType={onCycleSetType}
                onFillPrevious={onFillPrevious}
                onRegisterInput={onRegisterInput}
                onFocusSet={(setId, setIndex) => onFocusSet(exercise.id, setId, setIndex)}
                onUpdateSet={onUpdateSet}
                onInputKey={onInputKey}
                onCompleteSet={onCompleteSet}
                onAdjustWeight={onAdjustWeight}
                onOpenPlate={onOpenPlate}
                onAddSet={onAddSet}
                onNotesChange={(notes) => onExerciseNotes(exercise.id, notes)}
              />
            );
          })}
        </div>

        {active.exercises.length === 0 && <p className="gym-session-empty">Choose an exercise to start logging sets.</p>}
        <button type="button" className={styles.addExercise} onClick={onAddExercise}><Plus size={18} aria-hidden="true" />Add exercise</button>

        {(!simple || active.notes) && <label className={styles.workoutNotes}>
          <span>Workout notes</span>
          <textarea value={active.notes} placeholder="Add note" onChange={(event) => onWorkoutNotes(event.target.value)} />
        </label>}
      </main>

      <div className="gym-session-action-dock" aria-label="Workout actions">
        <button type="button" className="gym-session-dock-add" onClick={onAddExercise}><Plus size={18} aria-hidden="true" /> Add exercise</button>
        <button type="button" className="gym-session-dock-finish" onClick={onFinish}>Finish workout <span>{completedSets}/{totalSets}</span></button>
      </div>

      {prToast && <div className="lifeos-toast" role="status"><Trophy size={17} aria-hidden="true" /><span><strong>New PR</strong> {prToast}</span></div>}

      {exerciseTarget && (
        <GymExercisePicker
          query={exerciseQuery}
          exercises={filteredExercises}
          library={library}
          onQuery={onExerciseQuery}
          onClose={onCloseExercisePicker}
          onSelect={onSelectExercise}
          onCreate={onCreateExercise}
        />
      )}

      {exerciseMenuId && (
        <GymExerciseActionSheet
          active={active}
          exerciseId={exerciseMenuId}
          onClose={onCloseExerciseMenu}
          onMove={onMoveExercise}
          onToggleSuperset={onToggleSuperset}
          onOpenPlate={onOpenPlateForExercise}
          onRemove={onRemoveExercise}
        />
      )}

      {plateCalc && (
        <GymPlateCalculator
          value={plateCalc}
          unit={state.unit}
          onTarget={onPlateTarget}
          onBar={onPlateBar}
          onClose={onClosePlate}
          onUse={onUsePlate}
        />
      )}
    </section>
  );
}
