"use client";

import {
  Check,
  Plus,
  Search,
  X,
} from "lucide-react";
import { swapChoices } from "@/lib/gym/gym-swaps";
import { LiftIcon } from "./gym-illustrations";
import { useEffect, useRef, useState } from "react";
import type {
  GymExerciseDefinition,
  GymUnit,
} from "@/lib/gym/gym-model";
import {
  numberFromInput,
  plateBreakdown,
  plateSizes,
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
  swapName?: string;
  source?: GymExerciseDefinition;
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
  swapName, source,
  onQuery,
  onClose,
  onSelect,
  onCreate,
}: GymExercisePickerProps) {
  const dialogRef = useGymDialog(onClose);
  const initialMuscle = source?.muscle;
  const [equipment, setEquipment] = useState("");
  const [muscleFilter, setMuscleFilter] = useState(initialMuscle ?? "All");
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => { if (results.current) results.current.scrollTop = 0; }, [query, muscleFilter, equipment]);
  const muscleGroups = ["All", ...new Set([...(initialMuscle ? [initialMuscle] : []), ...library.map((exercise) => exercise.muscle)])];
  const gear = [...new Set(library.map(item => item.equipment).filter(Boolean))].sort();
  const existingIds = new Set(existingExerciseIds);
  const matches = exercises.filter(item => (muscleFilter === "All" || item.muscle === muscleFilter)
    && (!equipment || item.equipment === equipment));
  const { ordered: visibleExercises, similar } = source ? swapChoices(source, matches, existingIds)
    : { ordered: matches, similar: new Set<string>() };
  const trimmed = query.trim();
  const canCreate = Boolean(trimmed)
    && !library.some((exercise) => exercise.name.toLowerCase() === trimmed.toLowerCase());

  return (
    <div className={styles.pickerBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className={styles.picker} role="dialog" aria-modal="true" aria-label="Exercise library">
        <header>
          <strong>{swapName ? "Swap for today" : "Add exercise"}</strong>
          <button type="button" data-gym-dialog-initial-focus onClick={onClose} aria-label="Close exercise library"><X size={20} aria-hidden="true" /></button>
        </header>
        <div className="gym-find">
          <label className={styles.search}>
            <Search size={17} aria-hidden="true" />
            <input data-gym-dialog-search type="search" enterKeyHint="search" onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} aria-label="Search exercises" value={query} placeholder={swapName ? "Find a replacement" : "Search exercises"} onChange={(event) => onQuery(event.target.value)} />
          </label>
          <select aria-label="Equipment" value={equipment} onChange={event => setEquipment(event.target.value)}>
            <option value="">Any gear</option>
            {gear.map(name => <option value={name} key={name}>{name}</option>)}
          </select>
        </div>
        <div className="lifeos-filters gym-exercise-filters" aria-label="Filter exercises by muscle group">
          {muscleGroups.map((muscle) => (
            <button key={muscle} type="button" aria-pressed={muscleFilter === muscle} onClick={() => setMuscleFilter(muscle)}>{muscle}</button>
          ))}
        </div>
        <div className={styles.exerciseLibrary} ref={results}>
          {swapName && <p className="gym-swap-note">Replacing {swapName}. Your saved routine stays the same.</p>}
          {visibleExercises.map((exercise) => {
            const alreadyAdded = existingIds.has(exercise.id);
            return (
              <button type="button" key={exercise.id} disabled={alreadyAdded}
                aria-label={alreadyAdded ? `${exercise.name} already in workout` : undefined}
                onClick={() => onSelect(exercise)}>
                <LiftIcon id={exercise.id} muscle={exercise.muscle} />
                <span><strong>{exercise.name}</strong><small>{exercise.muscle} · {exercise.equipment}{alreadyAdded ? " · Added" : similar.has(exercise.id) ? " · Similar movement" : ""}</small></span>
                {alreadyAdded ? <Check size={17} aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
              </button>
            );
          })}
          {visibleExercises.length === 0 && (
            <div className="gym-exercise-empty-filter">
              <p className="gym-exercise-no-matches">{muscleFilter === "All" ? "No matching exercises." : "No matches in this group."}</p>
              {equipment && <button type="button" onClick={() => setEquipment("")}>Show all equipment</button>}
              {muscleFilter !== "All" && <button type="button" onClick={() => setMuscleFilter("All")}>Show all groups</button>}
            </div>
          )}
          {canCreate && !swapName && (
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

// Keep incomplete decimal entries visible while the plate calculation updates.
// Otherwise entering "2.5" briefly turns "2." into "2" and moves the caret.
function GymPlateNumberInput({ value, onValueChange }: { value: number; onValueChange(value: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  // A rack tap can change the number without blurring the field in Safari.
  if (draft !== null && (numberFromInput(draft) ?? 0) !== value) setDraft(null);
  return (
    <input
      inputMode="decimal"
      enterKeyHint="done"
      value={draft ?? value}
      onFocus={(event) => { setDraft(event.currentTarget.value); event.currentTarget.select(); }}
      onChange={(event) => {
        const text = event.currentTarget.value;
        if (!/^\d{0,6}([.,]\d{0,2})?$/.test(text)) return;
        setDraft(text);
        onValueChange(numberFromInput(text) ?? 0);
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
    />
  );
}

type Stack = ReturnType<typeof plateBreakdown>["plates"];
const plateColors = ["var(--swatch-pink)", "var(--swatch-blue)", "var(--swatch-orange)", "var(--swatch-green)", "var(--swatch-purple)", "var(--swatch-teal)", "var(--ink-gray)"];
const plateColor = (unit: GymUnit, weight: number) => plateColors[plateSizes[unit].findIndex(size => size === weight)];

// Draw a mirrored pair of sleeves. Keep the illustration bounded even while typing a large total.
function LoadedBar({ plates, unit }: { plates: Stack; unit: GymUnit }) {
  const count = plates.reduce((n, plate) => n + plate.count, 0);
  const width = Math.min(14, 82 / Math.max(1, count));
  const stack: number[] = [];
  for (const plate of plates) {
    for (let i = 0; i < plate.count && stack.length < 16; i++) stack.push(plate.weight);
  }
  return <svg className="plate-bar" viewBox="0 0 320 78" aria-hidden="true">
    <rect x="8" y="36" width="304" height="6" rx="3" fill="var(--ink-gray)" />
    {[-1, 1].map(side => <g key={side} transform={`translate(160 39) scale(${side} 1)`}>
      <rect x="48" y="-6" width="106" height="12" rx="3" fill="var(--ink-light)" />
      <rect x="48" y="-11" width="6" height="22" rx="2" fill="var(--ink-gray)" />
      {count > 16 ? <text x="92" y="-14" textAnchor="middle" fill="currentColor" transform={side < 0 ? "translate(184 0) scale(-1 1)" : undefined}>×{count}</text> : stack.map((weight, i) => {
        const height = 22 + 48 * Math.sqrt(weight / plateSizes[unit][0]);
        return <rect key={i} x={55 + i * width} y={-height / 2} width={width - 1} height={height}
          rx="3" fill={plateColor(unit, weight)} stroke="var(--deep-3)" />;
      })}
    </g>)}
  </svg>;
}

interface GymPlateCalculatorProps {
  initialTarget: number | null;
  unit: GymUnit;
  onClose(): void;
  onUse(weight: number): void;
}

export function GymPlateCalculator({ initialTarget, unit, onClose, onUse }: GymPlateCalculatorProps) {
  const dialogRef = useGymDialog(onClose);
  // Only Use needs to re-render the workout and its set list.
  const [barWeight, setBar] = useState(unit === "lb" ? 45 : 20);
  const [target, setTotal] = useState(initialTarget || barWeight);
  // Preserve the actual plates tapped, even when a shorter combination exists.
  const [picked, setPicked] = useState<Stack | null>(null);
  const roundedTarget = roundWeight(target);
  const bar = roundWeight(barWeight);
  const rack = plateSizes[unit];
  const plates = picked ?? plateBreakdown(roundedTarget, bar, unit).plates;
  const total = (stack: Stack) => roundWeight(bar + stack.reduce((sum, p) => sum + 2 * p.weight * p.count, 0));
  const loaded = total(plates);
  const below = roundedTarget < bar;
  const unmatched = loaded !== roundedTarget;
  const setLoad = (stack: Stack) => {
    setPicked(stack);
    setTotal(total(stack));
  };
  const pair = (weight: number, delta: 1 | -1) => {
    const stack = rack.map(size => ({
      weight: size, count: (plates.find(p => p.weight === size)?.count ?? 0) + (size === weight ? delta : 0),
    })).filter(p => p.count > 0);
    setLoad(stack);
  };
  const setTarget = (weight: number) => { setPicked(null); setTotal(weight); };

  return (
    <div className={styles.actionBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className={styles.plateSheet} role="dialog" aria-modal="true" aria-label="Plate calculator">
        <div className={styles.actionTitle}><strong>Plates · {unit}</strong><button type="button" onClick={onClose} aria-label="Close"><X size={19} /></button></div>
        <div className={styles.plateFields}>
          <label><span>Total</span><GymPlateNumberInput value={target} onValueChange={setTarget} /></label>
          <label><span>Bar</span><GymPlateNumberInput value={barWeight} onValueChange={weight => { setPicked(null); setBar(weight); }} /></label>
        </div>
        <div className={styles.plateResult}>
          <LoadedBar plates={plates} unit={unit} />
          <span aria-live="polite">{loaded} {unit} total · {plates.length ? "Plates per side" : "Empty bar"}</span>
          {plates.length > 0 && <div>{plates.map(({ weight, count }) =>
            <button type="button" key={weight} onClick={() => pair(weight, -1)}
              aria-label={`Remove one ${weight} ${unit} plate per side`}>
              <i style={{ background: plateColor(unit, weight) }} />{count} × {weight}<X size={14} aria-hidden="true" />
            </button>)}</div>}
        </div>
        {unmatched && <div className="plate-match">
          <small>{below ? "Total is lighter than the bar." : "Custom load. Closest matches"}</small>
          {(below ? [loaded] : [loaded, roundWeight(loaded + 2 * rack[rack.length - 1])]).map(weight =>
            <button type="button" key={weight} onClick={() => setTarget(weight)}>{weight} {unit}</button>)}
        </div>}
        <div className="plate-rack" data-unit={unit} role="group" aria-label="Add one plate to each side">
          <span>{unmatched ? `Add to ${loaded} ${unit}` : "Add a pair"}</span>
          <button type="button" onClick={() => setLoad([])}>Clear plates</button>
          <div>{rack.map(weight => <button type="button" key={weight} onClick={() => pair(weight, 1)}
            aria-label={`Add ${weight} ${unit} per side`}><i style={{ background: plateColor(unit, weight) }} />{weight}</button>)}</div>
        </div>
        <button type="button" className={styles.useWeight} disabled={below || !roundedTarget || !Number.isFinite(roundedTarget)} onClick={() => onUse(roundedTarget)}>Use {roundedTarget} {unit}</button>
      </section>
    </div>
  );
}
