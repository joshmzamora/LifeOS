"use client";

import { Calculator, Check, Link2, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import type {
  GymSet,
  GymUnit,
  GymWorkoutExercise,
  GymWorkoutLog,
} from "@/lib/gym/gym-model";
import {
  cardioMinutesInputValue,
  cardioSecondsFromMinutes,
  numberFromInput,
  previousSetDisplayLabel,
  previousSetsForExercise,
  setBadge,
  setType,
  setTypeName,
} from "@/lib/gym/gym-surface-helpers";
import { useEffect, useMemo, useRef, useState } from "react";
import type {
  FocusEvent as ReactFocusEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { useHold } from "@/components/hold-menu";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";
import { playHaptic } from "@/lib/haptics";

// Keep a user's unfinished decimal (such as "2." or "0.5") visible while
// editing; the workout model still receives parsed numbers for autosave.
interface GymDecimalInputProps {
  value: number | null | undefined;
  ariaLabel: string;
  placeholder: string;
  enterKeyHint?: "next" | "done";
  inputRef?: (node: HTMLInputElement | null) => void;
  onFocus?: (event: ReactFocusEvent<HTMLInputElement>) => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
  onValueChange(value: number | null): void;
  /** How `value` reads back after storing an entry, when storage changes it. */
  storedValue?: (entry: number | null) => number | null;
}

function GymDecimalInput({ value, ariaLabel, placeholder, enterKeyHint, inputRef, onFocus, onKeyDown, onValueChange, storedValue = (entry) => entry }: GymDecimalInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  // A stepper, plate or Previous tap can change the value while this field
  // keeps focus. The draft then no longer describes it, so show the new value.
  const current = draft !== null && storedValue(numberFromInput(draft)) === (value ?? null) ? draft : value ?? "";
  return (
    <input
      ref={inputRef}
      aria-label={ariaLabel}
      inputMode="decimal"
      enterKeyHint={enterKeyHint}
      value={current}
      placeholder={placeholder}
      onFocus={(event) => { setDraft(event.currentTarget.value); onFocus?.(event); }}
      onBlur={() => setDraft(null)}
      onChange={(event) => {
        const text = event.currentTarget.value;
        setDraft(text);
        onValueChange(numberFromInput(text));
      }}
      onKeyDown={onKeyDown}
    />
  );
}

const storedCardioMinutes = (minutes: number | null) => cardioMinutesInputValue(cardioSecondsFromMinutes(minutes));

function HoldButton({ label, ariaLabel, onStep }: { label: string; ariaLabel: string; onStep(): void }) {
  const timer = useRef<number | null>(null);
  const delay = useRef(110);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  const stop = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const step = () => {
    onStep();
    playHaptic("selection");
  };
  function loop() {
    step();
    delay.current = Math.max(45, delay.current * 0.88);
    timer.current = window.setTimeout(loop, delay.current);
  }
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onPointerDown={(event) => {
        event.preventDefault();
        stop();
        delay.current = 110;
        step();
        timer.current = window.setTimeout(loop, 300);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onClick={(event) => { if (event.detail === 0) step(); }}
    >{label}</button>
  );
}

interface GymActiveExerciseCardProps {
  exercise: GymWorkoutExercise;
  exerciseIndex: number;
  groupLabel: string | null;
  muscleLabel: string;
  unit: GymUnit;
  history: GymWorkoutLog[];
  isCardio: boolean;
  swipeOffsets: Record<string, number>;
  focusedSetId: string | null;
  weightStep: number;
  onOpenActions(exerciseId: string): void;
  onPointerDown(event: ReactPointerEvent<HTMLDivElement>, exerciseId: string, setId: string, setIndex: number): void;
  onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void;
  onPointerFinish(event: ReactPointerEvent<HTMLDivElement>): void;
  onCycleSetType(exerciseId: string, setId: string): void;
  onFillPrevious(exerciseId: string, setId: string, setIndex: number): void;
  onRegisterInput(setId: string, field: "weight" | "reps" | "duration", node: HTMLInputElement | null): void;
  onFocusSet(setId: string, setIndex: number): void;
  onUpdateSet(exerciseId: string, setId: string, patch: Partial<GymSet>): void;
  onInputKey(
    event: ReactKeyboardEvent<HTMLInputElement>,
    exerciseId: string,
    setId: string,
    setIndex: number,
    field: "weight" | "reps" | "duration",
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
  isCardio,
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
  const hold = useHold();
  const simple = usePreferences().gymLayout === "simple";
  const completedSets = exercise.sets.filter((set) => set.completed).length;
  const smallStep = weightStep / 2;
  const formatStep = (value: number) => `${Math.round(value * 100) / 100}`;
  const previousSets = useMemo(
    () => previousSetsForExercise(history, exercise.exerciseId, exercise.sets.length),
    [history, exercise.exerciseId, exercise.sets.length],
  );
  return (
    <article id={`gym-session-${exercise.id}`} className={styles.exerciseCard} data-superset={Boolean(exercise.supersetGroup)} data-finished={exercise.sets.every((set) => set.completed)} data-focused={exercise.sets.some((set) => set.id === focusedSetId)}>
      {groupLabel && <div className={styles.supersetTag}><Link2 size={12} />{groupLabel}</div>}
      <header className={styles.exerciseHeader} {...hold(() => onOpenActions(exercise.id))}>
        <div>
          <span>{exerciseIndex + 1}</span>
          <div>
            <strong>{exercise.name}</strong>
            <small>{muscleLabel}{exercise.targetReps ? ` · ${exercise.sets.length} × ${exercise.targetReps.min}–${exercise.targetReps.max} reps` : ""}</small>
            <span className="gym-exercise-completion">{completedSets}/{exercise.sets.length} sets logged</span>
          </div>
        </div>
        <button type="button" onClick={() => onOpenActions(exercise.id)} aria-label={`${exercise.name} actions`}><MoreHorizontal size={18} aria-hidden="true" /></button>
      </header>

      {!isCardio && <div className={styles.setHeader} aria-hidden="true">
        <span>Set</span><span>Previous</span><span>{unit}</span><span>Reps</span><span />
      </div>}

      <div className={styles.setList}>
        {exercise.sets.map((set, setIndex) => {
          const offset = swipeOffsets[set.id] ?? 0;
          const isFocused = focusedSetId === set.id;
          const type = setType(set);
          const previous = previousSets[setIndex];
          const hasPrevious = Boolean(previous);
          const cardio: NonNullable<GymSet["cardio"]> = set.cardio ?? { durationSeconds: null, distanceKm: null };
          const updateCardio = (patch: Partial<NonNullable<GymSet["cardio"]>>) => onUpdateSet(exercise.id, set.id, { cardio: { ...cardio, ...patch } });
          return (
            <div className={styles.setShell} key={set.id} data-complete={set.completed} data-set-type={type}>
              <div className={styles.swipeBehind} aria-hidden="true"><span><Check size={15} />Done</span><span><Trash2 size={15} />Delete</span></div>
              <div
                className={isCardio ? `${styles.setRow} gym-cardio-set-row` : styles.setRow}
                data-complete={set.completed}
                style={{ transform: `translate3d(${offset}px, 0, 0)` }}
                onPointerDown={(event) => onPointerDown(event, exercise.id, set.id, setIndex)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerFinish}
                onPointerCancel={onPointerFinish}
              >
                <button type="button" className={styles.setNumber} data-set-type={type} title={setTypeName(type)} onClick={() => onCycleSetType(exercise.id, set.id)} aria-label={`${setTypeName(type)}. Tap to change type`}>{setBadge(set, setIndex)}</button>
                {isCardio ? (
                  <>
                    <label className="gym-cardio-field"><span>Minutes</span><GymDecimalInput
                      inputRef={(node) => onRegisterInput(set.id, "duration", node)}
                      ariaLabel={`${exercise.name} interval ${setIndex + 1} duration in minutes`}
                      enterKeyHint={setIndex < exercise.sets.length - 1 ? "next" : "done"}
                      value={cardioMinutesInputValue(cardio.durationSeconds)}
                      storedValue={storedCardioMinutes}
                      placeholder="0"
                      onFocus={() => onFocusSet(set.id, setIndex)}
                      onValueChange={(minutes) => updateCardio({ durationSeconds: cardioSecondsFromMinutes(minutes) })}
                      onKeyDown={(event) => onInputKey(event, exercise.id, set.id, setIndex, "duration", setIndex === exercise.sets.length - 1)}
                    /></label>
                    <label className="gym-cardio-field"><span>km</span><GymDecimalInput
                      ariaLabel={`${exercise.name} interval ${setIndex + 1} distance in kilometers`}
                      value={cardio.distanceKm}
                      placeholder="0"
                      onFocus={() => onFocusSet(set.id, setIndex)}
                      onValueChange={(distanceKm) => updateCardio({ distanceKm })}
                    /></label>
                    <button type="button" className="gym-cardio-previous" disabled={!hasPrevious} aria-label={`Copy previous interval for ${exercise.name}, interval ${setIndex + 1}`} onClick={() => onFillPrevious(exercise.id, set.id, setIndex)}>Previous</button>
                  </>
                ) : (
                <>
                <button type="button" className={styles.previous} disabled={!hasPrevious} onClick={() => onFillPrevious(exercise.id, set.id, setIndex)} aria-label={`Copy previous set for ${exercise.name}, set ${setIndex + 1}`}>{previousSetDisplayLabel(previous)}</button>
                <GymDecimalInput
                  inputRef={(node) => onRegisterInput(set.id, "weight", node)}
                  ariaLabel={`${exercise.name} set ${setIndex + 1} weight`}
                  enterKeyHint="next"
                  value={set.weight}
                  placeholder="0"
                  onFocus={(event) => { onFocusSet(set.id, setIndex); event.currentTarget.select(); }}
                  onValueChange={(weight) => onUpdateSet(exercise.id, set.id, { weight })}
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
                </>
                )}
                <button type="button" className={styles.completeSet} data-complete={set.completed} onClick={() => onCompleteSet(exercise.id, set.id, setIndex)} aria-label={`${exercise.name}, set ${setIndex + 1}: ${set.completed ? "mark incomplete" : "complete set"}`} aria-pressed={set.completed}><Check size={17} aria-hidden="true" /></button>
              </div>
              {isCardio && (
                <div className="gym-cardio-extra">
                  <label>Incline %<GymDecimalInput ariaLabel={`${exercise.name} interval ${setIndex + 1} incline percentage`} value={cardio.inclinePercent} placeholder="Optional" onValueChange={(inclinePercent) => updateCardio({ inclinePercent })} /></label>
                  <label>Calories<input inputMode="numeric" aria-label={`${exercise.name} interval ${setIndex + 1} calories`} value={cardio.calories ?? ""} placeholder="Optional" onChange={(event) => updateCardio({ calories: numberFromInput(event.target.value) })} /></label>
                </div>
              )}

              {isFocused && !isCardio && (
                <div className={styles.quickSetTools}>
                  <HoldButton label={`−${formatStep(smallStep)}`} ariaLabel={`Decrease ${exercise.name} set ${setIndex + 1} weight by ${formatStep(smallStep)}`} onStep={() => onAdjustWeight(exercise.id, set.id, -smallStep)} />
                  <HoldButton label={`−${formatStep(weightStep)}`} ariaLabel={`Decrease ${exercise.name} set ${setIndex + 1} weight by ${formatStep(weightStep)}`} onStep={() => onAdjustWeight(exercise.id, set.id, -weightStep)} />
                  <button type="button" className="gym-quick-previous" disabled={!hasPrevious} onClick={() => onFillPrevious(exercise.id, set.id, setIndex)}>{previous ? `${previousSetDisplayLabel(previous)} →` : "Previous"}</button>
                  <HoldButton label={`+${formatStep(weightStep)}`} ariaLabel={`Increase ${exercise.name} set ${setIndex + 1} weight by ${formatStep(weightStep)}`} onStep={() => onAdjustWeight(exercise.id, set.id, weightStep)} />
                  <HoldButton label={`+${formatStep(smallStep)}`} ariaLabel={`Increase ${exercise.name} set ${setIndex + 1} weight by ${formatStep(smallStep)}`} onStep={() => onAdjustWeight(exercise.id, set.id, smallStep)} />
                  <button type="button" onClick={() => onOpenPlate(exercise.id, set.id)}><Calculator size={14} />Plates</button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button type="button" className={styles.addSet} onClick={() => onAddSet(exercise.id)}><Plus size={15} aria-hidden="true" />Add set</button>
      {(!simple || exercise.notes) && <details className={styles.exerciseNotes}>
        <summary>Notes</summary>
        <textarea aria-label={`Notes for ${exercise.name}`} value={exercise.notes} placeholder="Add note" onChange={(event) => onNotesChange(event.target.value)} />
      </details>}
    </article>
  );
}
