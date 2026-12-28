"use client";

/**
 * Two sheets over the workout (gym-focus.tsx): the whole workout, to do things in any order, and everything
 * else you can change about one exercise and one set.
 */
import { ArrowLeftRight, Sun, Calculator, Check, ChevronDown, ChevronUp, Ellipsis, History, Link2, Plus, Trash2, Unlink } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { LoadGrid, LoadSettings } from "@/lib/gym/gym-coach";
import { repRecords, warmupPlan } from "@/lib/gym/gym-training";
import { GymFormGuide } from "./gym-form-guide";
import { LiftTrend, MuscleMap } from "./gym-illustrations";
import { ModalSheet } from "@/components/modal-sheet";
import { sheetSaved } from "@/lib/pwa/sheet-motion";
import { formatGymDate, isCardioWorkoutExercise, type GymUnit, type GymWorkoutExercise, type ActiveGymWorkout, type GymExerciseDefinition, type GymSet, type GymSetType, type GymWorkoutLog } from "@/lib/gym/gym-model";
import { cardioMinutesInputValue, numberFromInput, previousSet, previousSetDisplayLabel, setType, supersetLabel } from "@/lib/gym/gym-surface-helpers";

export interface WorkoutEdits {
  unit?: GymUnit;
  equipment?: LoadSettings;
  onEquipment?(id: string, grid: LoadGrid | null): boolean;
  onWarmup?(exercise: GymWorkoutExercise, plan: ReturnType<typeof warmupPlan>): void;
  screen?: { enabled: boolean; status: "Requesting" | "Active" | "Unavailable" | "Paused"; toggle(): void; retry(): void };
  onRename(name: string): void;
  onWorkoutNotes(notes: string): void;
  onAddExercise(): void;
  onSwapExercise(exercise: ActiveGymWorkout["exercises"][number]): void;
  onDiscard(): void;
  onMoveExercise(exerciseId: string, direction: -1 | 1): void;
  onToggleSuperset(exerciseId: string): void;
  onRemoveExercise(exerciseId: string): void;
  onExerciseNotes(exerciseId: string, notes: string): void;
  onRemoveSet(exerciseId: string, setId: string): void;
  onOpenPlate(exerciseId: string, setId: string): void;
  onUpdateSet(exerciseId: string, setId: string, patch: Partial<GymSet>, carry?: string[]): void;
}

/** These fields save as you type, so the sheet may be swiped away. */
const saved = (event: ChangeEvent<HTMLElement>) => { const sheet = event.currentTarget.closest("dialog"); if (sheet) window.setTimeout(() => sheetSaved(sheet)); };

interface GymWorkoutListProps {
  later?: string[];
  active: ActiveGymWorkout;
  currentId: string | null;
  /** The exercise offered first. With it, the sheet asks what is next instead of showing where you are. */
  suggested: string | null;
  edits: WorkoutEdits;
  onPick(exerciseId: string): void;
  onOptions(exerciseId: string): void;
  onClose(): void;
}

export function GymWorkoutList({ later = [], active, currentId, suggested, edits, onPick, onOptions, onClose }: GymWorkoutListProps) {
  // A question that comes by itself must not be answered by a tap meant for the button under it.
  const settled = useRef(suggested === null);
  useEffect(() => {
    const timer = window.setTimeout(() => { settled.current = true; }, 300);
    return () => window.clearTimeout(timer);
  }, []);
  const done = (sets: GymSet[]) => sets.filter((set) => set.completed).length;
  // Asking what is next, what is finished only gets in the way.
  const rows = active.exercises.map((exercise, index) => ({ exercise, index })).filter(({ exercise }) => !suggested || done(exercise.sets) < exercise.sets.length)
    .sort((left, right) => Number(right.exercise.id === suggested) - Number(left.exercise.id === suggested) || left.index - right.index);
  return (
    <ModalSheet label={suggested ? "What’s next?" : "Your workout"} className="workout-list" calm onClose={onClose}>
      {suggested ? <h2>What’s next?</h2>
        : <input className="workout-list_name" aria-label="Workout name" value={active.name} enterKeyHint="done" onChange={(event) => { edits.onRename(event.target.value); saved(event); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />}
      <ul aria-label="Exercises">
        {rows.map(({ exercise, index }) => {
          const logged = done(exercise.sets), total = exercise.sets.length, group = supersetLabel(active, exercise.supersetGroup);
          const note = [logged === total ? "Done" : logged ? `${logged} of ${total} sets` : `${total} ${total === 1 ? "set" : "sets"}`, group, logged < total && later.includes(exercise.id) && exercise.id !== currentId ? "Do later" : exercise.id === suggested && index < active.exercises.findIndex(({ id }) => id === currentId) ? "Skipped earlier" : null].filter(Boolean).join(" · ");
          return (
            <li key={exercise.id} data-current={!suggested && exercise.id === currentId || undefined} data-first={exercise.id === suggested || undefined}>
              <button type="button" onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={() => { if (settled.current) onPick(exercise.id); }}>
                <i data-done={logged === total || undefined} style={{ "--part": logged / total } as React.CSSProperties} aria-hidden="true">{logged === total ? <Check size={16} strokeWidth={3} /> : index + 1}</i>
                <span><strong>{exercise.name}</strong><small>{note}</small></span>
              </button>
              {!suggested && <button type="button" className="workout-list_more" onClick={() => onOptions(exercise.id)} aria-label={`Change ${exercise.name}`}><Ellipsis size={19} aria-hidden="true" /></button>}
            </li>
          );
        })}
      </ul>
      {!suggested && <>
        <button type="button" className="lifeos-action workout-list_add" onClick={edits.onAddExercise}><Plus size={18} aria-hidden="true" />Add an exercise</button>
        <textarea className="lifeos-field" aria-label="Workout notes" rows={1} placeholder="Notes about this workout" value={active.notes} onChange={(event) => { edits.onWorkoutNotes(event.target.value); saved(event); }} />
        <button type="button" className="workout-list_discard" onClick={edits.onDiscard}>Discard workout</button>
      </>}
    </ModalSheet>
  );
}

const TYPES: Array<{ id: GymSetType; label: string }> = [{ id: "working", label: "Normal" }, { id: "warmup", label: "Warm-up" }, { id: "drop", label: "Drop set" }, { id: "failure", label: "To failure" }];

interface GymExerciseOptionsProps {
  active: ActiveGymWorkout;
  exerciseId: string;
  /** Without it, only the exercise. */
  setId: string | null;
  history: GymWorkoutLog[];
  library: GymExerciseDefinition[];
  edits: WorkoutEdits;
  onClose(): void;
}

export function GymExerciseOptions({ active, exerciseId, setId, history, library, edits, onClose }: GymExerciseOptionsProps) {
  const index = active.exercises.findIndex(({ id }) => id === exerciseId);
  const exercise = active.exercises[index];
  if (!exercise) return null;
  const setIndex = exercise.sets.findIndex(({ id }) => id === setId);
  const set = exercise.sets[setIndex];
  const lift = library.find(({ id }) => id === exercise.exerciseId);
  const cardio = isCardioWorkoutExercise(exercise, lift);
  const before = set && previousSet(history, exercise.exerciseId, setIndex, exercise.sets);
  const change = (patch: Partial<GymSet>) => edits.onUpdateSet(exercise.id, set!.id, patch);
  const metrics = { durationSeconds: null, distanceKm: null, ...set?.cardio };
  const last = index === active.exercises.length - 1;
  return (
    <ModalSheet label={`Change ${exercise.name}`} className="hold-menu workout-options" calm onClose={onClose}>
      <header className="lift-heading">
        <div><h2>{exercise.name}</h2>{lift && <p>{lift.muscle} · {lift.equipment}</p>}</div>
        {lift && <MuscleMap muscles={[lift.muscle]} />}
      </header>
      {!exercise.sets.some(item => item.completed) && <button type="button" className="lifeos-action button-secondary" onClick={() => edits.onSwapExercise(exercise)}><ArrowLeftRight size={18} aria-hidden="true" />Swap exercise</button>}
      {!cardio && edits.onWarmup &&
        <Warmup key={exercise.id + edits.unit} canInsert={!exercise.sets.some(item => item.completed || item.type === "warmup")}
          grid={edits.equipment?.[`${edits.unit}:${exercise.exerciseId}`]}
          remember={grid => edits.onEquipment?.(exercise.exerciseId, grid) ?? false}
          unit={edits.unit ?? "lb"} equipment={lift?.equipment}
          weight={exercise.sets.find(item => !item.type || item.type === "working")?.weight ?? 0}
          insert={rows => { edits.onWarmup?.(exercise, rows); onClose(); }} />}
      {set && (
        <section aria-label={`Set ${setIndex + 1}`}>
          <h3>Set {setIndex + 1}</h3>
          {cardio ? (
            <div className="workout-options_fields">
              <label><span>Incline %</span><input className="lifeos-field" inputMode="decimal" defaultValue={metrics.inclinePercent ?? ""} onChange={(event) => { change({ cardio: { ...metrics, inclinePercent: numberFromInput(event.target.value) } }); saved(event); }} /></label>
              <label><span>Calories</span><input className="lifeos-field" inputMode="numeric" defaultValue={metrics.calories ?? ""} onChange={(event) => { change({ cardio: { ...metrics, calories: numberFromInput(event.target.value) } }); saved(event); }} /></label>
            </div>
          ) : (
            <div className="simple-choices" role="group" aria-label="Kind of set">
              {TYPES.map(({ id, label }) => <button type="button" key={id} aria-pressed={setType(set) === id} onClick={() => change({ type: id })}>{label}</button>)}
            </div>
          )}
          {!cardio && <label className="gym-effort">Effort (RPE)
            <select className="lifeos-field" value={set.rpe ?? ""} onChange={event => change({ rpe: numberFromInput(event.target.value) })}>
              <option value="">Optional</option>
              {Array.from({ length: 10 }, (_, i) => i + 1).map(n => <option value={n} key={n}>{n}{n === 10 ? " · Max" : n === 1 ? " · Easy" : ""}</option>)}
            </select>
          </label>}
          <div className="hold-menu_actions">
            {before && <button type="button" onClick={() => { change({ weight: before.weight, reps: before.reps, cardio: before.cardio ? { ...before.cardio } : undefined }); onClose(); }}><History size={19} aria-hidden="true" />{cardio ? "Same as last time" : `Same as last time: ${previousSetDisplayLabel(before).replaceAll(" ", "\u00a0")}`}</button>}
            {!cardio && <button type="button" onClick={() => { onClose(); edits.onOpenPlate(exercise.id, set.id); }}><Calculator size={19} aria-hidden="true" />Plate calculator</button>}
            {exercise.sets.length > 1 && <button type="button" data-destructive onClick={() => { onClose(); edits.onRemoveSet(exercise.id, set.id); }}><Trash2 size={19} aria-hidden="true" />Remove this set</button>}
          </div>
        </section>
      )}
      <section aria-label="Exercise">
        {set && <h3>Exercise</h3>}
        <textarea className="lifeos-field" rows={1} aria-label={`Notes for ${exercise.name}`} placeholder="Notes, like seat height 4" value={exercise.notes} onChange={(event) => { edits.onExerciseNotes(exercise.id, event.target.value); saved(event); }} />
        <div className="hold-menu_actions">
          <button type="button" disabled={index === 0} onClick={() => edits.onMoveExercise(exercise.id, -1)}><ChevronUp size={19} aria-hidden="true" />Move earlier</button>
          <button type="button" disabled={last} onClick={() => edits.onMoveExercise(exercise.id, 1)}><ChevronDown size={19} aria-hidden="true" />Move later</button>
          <button type="button" disabled={!exercise.supersetGroup && last} onClick={() => { edits.onToggleSuperset(exercise.id); onClose(); }}>
            {exercise.supersetGroup ? <Unlink size={19} aria-hidden="true" /> : <Link2 size={19} aria-hidden="true" />}{exercise.supersetGroup ? "Remove superset" : "Superset with the next one"}
          </button>
          <button type="button" data-destructive onClick={() => { onClose(); edits.onRemoveExercise(exercise.id); }}><Trash2 size={19} aria-hidden="true" />Remove exercise</button>
        </div>
      </section>
      {edits.screen && <div className="hold-menu_actions">
        <button type="button" role="switch" aria-label="Keep screen awake" aria-checked={edits.screen.enabled} onClick={edits.screen.toggle}>
          <Sun size={19} aria-hidden="true" />Keep screen awake · {edits.screen.enabled ? edits.screen.status : "Off"}
        </button>
        {edits.screen.enabled && edits.screen.status === "Paused" &&
          <button type="button" onClick={edits.screen.retry}>Try keeping screen awake again</button>}
      </div>}
      <button type="button" className="lifeos-action" onClick={onClose}>Done</button>
    </ModalSheet>
  );
}

export function LiftHistory({ exercise, history, unit, lift, onClose }: {
  exercise: ActiveGymWorkout["exercises"][number]; history: GymWorkoutLog[]; unit: GymUnit;
  lift?: GymExerciseDefinition; onClose(): void;
}) {
  const sessions = [];
  for (const log of history) {
    const entries = log.exercises.filter(item => item.exerciseId === exercise.exerciseId);
    const sets = entries.flatMap(item => item.sets.filter(set => set.completed));
    if (!sets.length) continue;
    sessions.push({ log, sets, notes: entries.map(item => item.notes).filter(Boolean).join(" · ") });
    if (sessions.length === 6) break;
  }
  const cardio = isCardioWorkoutExercise(exercise, lift);
  return <ModalSheet label="Exercise history" className="hold-menu workout-options" calm onClose={onClose}>
    <header className="lift-heading">
      <div><h2>{exercise.name}</h2>{lift && <p>{lift.muscle} · {lift.equipment}</p>}</div>
      {lift && <MuscleMap muscles={[lift.muscle]} />}
    </header>
    {!cardio && lift && !lift.id.startsWith("custom-") && <GymFormGuide id={lift.id} />}
    {!cardio && <LiftTrend history={history} unit={unit} id={exercise.exerciseId} />}
    {!cardio && sessions.length > 0 && <RepBests history={history} exerciseId={exercise.exerciseId} unit={unit} />}
    {!sessions.length && <p>Completed sets will appear here after you finish this workout.</p>}
    <ol className="lift-sessions" aria-label="Recent sessions">
      {sessions.map(({ log, sets, notes }) => <li key={log.id}>
        <strong>{formatGymDate(log.endedAt)}</strong>
        <div>{sets.map(set => <span key={set.id}>
          {set.type === "warmup" ? "Warm-up · " : set.type === "drop" ? "Drop · " : set.type === "failure" ? "Failure · " : ""}
          {cardio ? [set.cardio?.durationSeconds && `${cardioMinutesInputValue(set.cardio.durationSeconds)} min`,
            set.cardio?.distanceKm && `${set.cardio.distanceKm} km`].filter(Boolean).join(" · ") || "Logged"
            : set.weight ? `${set.weight} ${unit} × ${set.reps ?? "–"}` : `${set.reps ?? "–"} reps`}
          {!cardio && set.rpe != null && ` · RPE ${set.rpe}`}
        </span>)}</div>
        {notes && <small>{notes}</small>}
      </li>)}
    </ol>
    <button type="button" className="lifeos-action button-secondary" onClick={onClose}>Back to workout</button>
  </ModalSheet>;
}

function RepBests({ history, exerciseId, unit }: { history: GymWorkoutLog[]; exerciseId: string; unit: GymUnit }) {
  const [open, setOpen] = useState(false);
  const records = open ? repRecords(history, exerciseId) : [];
  return <details className="gym-warmup" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Personal bests by reps<ChevronDown size={17} aria-hidden="true" /></summary>
    {open && (records.length ? <div className="gym-contributors">
      {records.map(row => <p key={row.reps}><span>{row.reps} {row.reps === 1 ? "rep" : "reps"}</span><strong>{row.weight} {unit}</strong>
        <time dateTime={row.date}>{new Date(row.date).toLocaleDateString(undefined, { year: "2-digit", month: "short", day: "numeric" })}</time></p>)}
    </div> : <p>No weighted sets recorded yet.</p>)}
  </details>;
}

function Warmup({ weight, unit, equipment, insert, grid, remember, canInsert }: {
  grid?: LoadGrid; canInsert: boolean; remember(grid: LoadGrid | null): boolean;
  weight: number; unit: GymUnit; equipment?: string; insert(rows: ReturnType<typeof warmupPlan>): void;
}) {
  const [quick, setQuick] = useState(false);
  const base = equipment === "Barbell" ? (unit === "lb" ? 45 : 20) : 0;
  const increment = unit === "lb" ? 5 : 2.5;
  const [minimum, setMinimum] = useState(String(grid?.minimum ?? base));
  const [step, setStep] = useState(String(grid?.step ?? increment));
  const [failed, setFailed] = useState(false);
  const min = numberFromInput(minimum) ?? -1, by = numberFromInput(step) ?? 0;
  const valid = min >= 0 && by > 0 && [min, by].every(n => n <= 10000 && Math.round(n * 100) / 100 === n);
  const saved = grid && grid.minimum === min && grid.step === by;
  const rows = valid ? warmupPlan(weight, min, by, quick) : [];
  return <details className="gym-warmup">
    <summary>{canInsert ? "Warm-up calculator & weights" : "Equipment weights"}<ChevronDown size={17} aria-hidden="true" /></summary>
    <p>Match the weights available for this lift. Saved settings apply to the dial and future workouts on this device.</p>
    <div className="workout-options_fields">
      <label>Minimum ({unit})<input className="lifeos-field" inputMode="decimal" value={minimum} onChange={e => setMinimum(e.target.value)} /></label>
      <label>Step ({unit})<input className="lifeos-field" inputMode="decimal" value={step} onChange={e => setStep(e.target.value)} /></label>
    </div>
    <button type="button" className="lifeos-action button-secondary" disabled={!valid} onClick={() => {
      const ok = remember(saved ? null : { minimum: min, step: by });
      setFailed(!ok);
      if (ok && saved) { setMinimum(String(base)); setStep(String(increment)); }
    }}>{saved ? "Reset saved weights" : "Remember for this lift"}</button>
    {failed && <p role="alert">Couldn’t save on this device.</p>}
    {!valid && <p>Use a positive step and up to two decimal places.</p>}
    {canInsert && (weight > 0 ? <>
      <p>Before {weight} {unit} · Edit any set after adding it.</p>
      <div className="lifeos-segmented" role="group" aria-label="Warm-up length">
        <button type="button" aria-pressed={quick} onClick={() => setQuick(true)}>Quick</button>
        <button type="button" aria-pressed={!quick} onClick={() => setQuick(false)}>Standard</button>
      </div>
      {rows.length ? <>
        <p aria-live="polite">{rows.map(row => row.weight + " " + unit + " × " + row.reps).join(" · ")}</p>
        <button type="button" className="lifeos-action button-primary" onClick={() => insert(rows)}>Add {rows.length} warm-up {rows.length === 1 ? "set" : "sets"}</button>
      </> : <p>No lighter steps available. Check the minimum and step.</p>}
    </> : <p>Enter your first working weight in the workout, then open this calculator.</p>)}
  </details>;
}
