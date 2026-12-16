"use client";

import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Link2,
  Plus,
  Search,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  ActiveGymWorkout,
  GymExerciseDefinition,
  GymUnit,
} from "@/lib/gym/gym-model";
import {
  numberFromInput,
  plateBreakdown,
  roundWeight,
} from "@/lib/gym/gym-surface-helpers";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

function useGymDialog(onClose: () => void) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const focusableInDialog = () => [...(dialog?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]'
    ) ?? [])].filter((element) => element.getClientRects().length > 0);
    // Avoid summoning the phone keyboard before the user chooses to search.
    // Fine-pointer users can start typing immediately.
    const prefersTouch = window.matchMedia?.("(hover: none) and (pointer: coarse)").matches ?? false;
    const firstControl = prefersTouch
      ? dialog?.querySelector<HTMLElement>("[data-gym-dialog-initial-focus]") ?? focusableInDialog()[0]
      : dialog?.querySelector<HTMLElement>("[data-gym-dialog-search]") ?? focusableInDialog()[0];
    firstControl?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = focusableInDialog();
      if (!focusable.length) { event.preventDefault(); dialog?.focus(); return; }
      if (!dialog?.contains(document.activeElement)) {
        event.preventDefault();
        focusable[event.shiftKey ? focusable.length - 1 : 0].focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, []);

  return dialogRef;
}

interface GymExercisePickerProps {
  query: string;
  exercises: GymExerciseDefinition[];
  library: GymExerciseDefinition[];
  existingExerciseIds?: readonly string[];
  onQuery(value: string): void;
  onClose(): void;
  onSelect(exercise: GymExerciseDefinition): void;
  onCreate(): void;
}

export function GymExercisePicker({
  query,
  exercises,
  library,
  existingExerciseIds = [],
  onQuery,
  onClose,
  onSelect,
  onCreate,
}: GymExercisePickerProps) {
  const dialogRef = useGymDialog(onClose);
  const [muscleFilter, setMuscleFilter] = useState("All");
  const muscleGroups = ["All", ...new Set(library.map((exercise) => exercise.muscle))];
  const visibleExercises = muscleFilter === "All" ? exercises : exercises.filter((exercise) => exercise.muscle === muscleFilter);
  const existingIds = new Set(existingExerciseIds);
  const trimmed = query.trim();
  const canCreate = Boolean(trimmed)
    && !library.some((exercise) => exercise.name.toLowerCase() === trimmed.toLowerCase());

  return (
    <div className={styles.pickerBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className={styles.picker} role="dialog" aria-modal="true" aria-label="Exercise library">
        <header>
          <strong>Add exercise</strong>
          <button type="button" data-gym-dialog-initial-focus onClick={onClose} aria-label="Close exercise library"><X size={20} aria-hidden="true" /></button>
        </header>
        <label className={styles.search}>
          <Search size={17} aria-hidden="true" />
          <input data-gym-dialog-search type="search" enterKeyHint="search" onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} aria-label="Search exercises" value={query} placeholder="Search exercises" onChange={(event) => onQuery(event.target.value)} />
        </label>
        <div className="lifeos-filters gym-exercise-filters" aria-label="Filter exercises by muscle group">
          {muscleGroups.map((muscle) => (
            <button key={muscle} type="button" aria-pressed={muscleFilter === muscle} onClick={() => setMuscleFilter(muscle)}>{muscle}</button>
          ))}
        </div>
        <div className={styles.exerciseLibrary}>
          {visibleExercises.map((exercise) => {
            const alreadyAdded = existingIds.has(exercise.id);
            return (
              <button type="button" key={exercise.id} disabled={alreadyAdded}
                aria-label={alreadyAdded ? `${exercise.name} already in workout` : undefined}
                onClick={() => onSelect(exercise)}>
                <span><strong>{exercise.name}</strong><small>{exercise.muscle} · {exercise.equipment}{alreadyAdded ? " · Added" : ""}</small></span>
                {alreadyAdded ? <Check size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
              </button>
            );
          })}
          {visibleExercises.length === 0 && (
            <div className="gym-exercise-empty-filter">
              <p className="gym-exercise-no-matches">{muscleFilter === "All" ? "No matching exercises." : "No matches in this group."}</p>
              {muscleFilter !== "All" && <button type="button" onClick={() => setMuscleFilter("All")}>Show all groups</button>}
            </div>
          )}
          {canCreate && (
            <button type="button" className={styles.createExercise} onClick={onCreate}>
              <span><strong>Create “{trimmed}”</strong><small>Custom exercise</small></span>
              <Plus size={17} aria-hidden="true" />
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

interface GymExerciseActionSheetProps {
  active: ActiveGymWorkout;
  exerciseId: string;
  onClose(): void;
  onMove(exerciseId: string, direction: -1 | 1): void;
  onToggleSuperset(exerciseId: string): void;
  onOpenPlate(exerciseId: string): void;
  onRemove(exerciseId: string): void;
}

export function GymExerciseActionSheet({
  active,
  exerciseId,
  onClose,
  onMove,
  onToggleSuperset,
  onOpenPlate,
  onRemove,
}: GymExerciseActionSheetProps) {
  const dialogRef = useGymDialog(onClose);
  const index = active.exercises.findIndex((exercise) => exercise.id === exerciseId);
  const exercise = active.exercises[index];
  if (!exercise) return null;

  return (
    <div className={styles.actionBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className={styles.actionSheet} role="dialog" aria-modal="true" aria-label={`${exercise.name} actions`}>
        <div className={styles.actionTitle}><strong>{exercise.name}</strong><button type="button" onClick={onClose} aria-label="Close"><X size={19} /></button></div>
        <div className={styles.actionList}>
          <button type="button" disabled={index === 0} onClick={() => onMove(exercise.id, -1)}><ChevronUp size={18} /><span>Move up</span></button>
          <button type="button" disabled={index === active.exercises.length - 1} onClick={() => onMove(exercise.id, 1)}><ChevronDown size={18} /><span>Move down</span></button>
          <button type="button" disabled={!exercise.supersetGroup && index === active.exercises.length - 1} onClick={() => onToggleSuperset(exercise.id)}>
            {exercise.supersetGroup ? <Unlink size={18} /> : <Link2 size={18} />}
            <span>{exercise.supersetGroup ? "Remove superset" : "Superset with next"}</span>
          </button>
          <button type="button" onClick={() => onOpenPlate(exercise.id)}><Calculator size={18} /><span>Plate calculator</span></button>
          <button type="button" className={styles.destructiveAction} onClick={() => onRemove(exercise.id)}><Trash2 size={18} /><span>Remove exercise</span></button>
        </div>
      </section>
    </div>
  );
}

// Keep incomplete decimal entries visible while the plate calculation updates.
// Otherwise entering "2.5" briefly turns "2." into "2" and moves the caret.
function GymPlateNumberInput({ value, onValueChange }: { value: number; onValueChange(value: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      inputMode="decimal"
      enterKeyHint="done"
      value={draft ?? value}
      onFocus={(event) => setDraft(event.currentTarget.value)}
      onChange={(event) => {
        const text = event.currentTarget.value;
        setDraft(text);
        onValueChange(numberFromInput(text) ?? 0);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  );
}

interface GymPlateCalculatorProps {
  value: {
    exerciseId: string;
    setId: string;
    target: number;
    bar: number;
  };
  unit: GymUnit;
  onTarget(value: number): void;
  onBar(value: number): void;
  onClose(): void;
  onUse(): void;
}

export function GymPlateCalculator({
  value,
  unit,
  onTarget,
  onBar,
  onClose,
  onUse,
}: GymPlateCalculatorProps) {
  const dialogRef = useGymDialog(onClose);
  const breakdown = plateBreakdown(value.target, value.bar, unit);
  const roundedTarget = roundWeight(value.target);

  return (
    <div className={styles.actionBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className={styles.plateSheet} role="dialog" aria-modal="true" aria-label="Plate calculator">
        <div className={styles.actionTitle}><strong>Plates</strong><button type="button" onClick={onClose} aria-label="Close"><X size={19} /></button></div>
        <div className={styles.plateFields}>
          <label><span>Total</span><GymPlateNumberInput value={value.target} onValueChange={onTarget} /></label>
          <label><span>Bar</span><GymPlateNumberInput value={value.bar} onValueChange={onBar} /></label>
        </div>
        <div className={styles.plateResult}>
          <span>Per side</span>
          <div>{breakdown.plates.length === 0 ? <strong>No plates</strong> : breakdown.plates.map((plate) => <strong key={plate.weight}>{plate.count}×{plate.weight}</strong>)}</div>
          {breakdown.remainder > 0 && <small>+ {breakdown.remainder} {unit} per side unmatched</small>}
        </div>
        <button type="button" className={styles.useWeight} onClick={onUse}>Use {roundedTarget} {unit}</button>
      </section>
    </div>
  );
}
