"use client";

/**
 * Two sheets over the workout (gym-focus.tsx): the whole workout, to do things in any order, and everything
 * else you can change about one exercise and one set.
 */
import { ArrowLeftRight, Sun, Calculator, Check, ChevronDown, ChevronUp, Ellipsis, History, Link2, Plus, Trash2, Unlink } from "lucide-react";
import { useEffect, useRef, type ChangeEvent } from "react";
import { LiftTrend, MuscleMap } from "./gym-illustrations";
import { ModalSheet } from "@/components/modal-sheet";
import { sheetSaved } from "@/lib/pwa/sheet-motion";
import { formatGymDate, isCardioWorkoutExercise, type GymUnit, type ActiveGymWorkout, type GymExerciseDefinition, type GymSet, type GymSetType, type GymWorkoutLog } from "@/lib/gym/gym-model";
import { cardioMinutesInputValue, numberFromInput, previousSet, previousSetDisplayLabel, setType, supersetLabel } from "@/lib/gym/gym-surface-helpers";

export interface WorkoutEdits {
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
  const before = set && previousSet(history, exercise.exerciseId, setIndex);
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
    {!cardio && <LiftTrend history={history} unit={unit} id={exercise.exerciseId} />}
    {!sessions.length && <p>Completed sets will appear here after you finish this workout.</p>}
    <ol className="lift-sessions" aria-label="Recent sessions">
      {sessions.map(({ log, sets, notes }) => <li key={log.id}>
        <strong>{formatGymDate(log.endedAt)}</strong>
        <div>{sets.map(set => <span key={set.id}>
          {set.type === "warmup" ? "Warm-up · " : set.type === "drop" ? "Drop · " : set.type === "failure" ? "Failure · " : ""}
          {cardio ? [set.cardio?.durationSeconds && `${cardioMinutesInputValue(set.cardio.durationSeconds)} min`,
            set.cardio?.distanceKm && `${set.cardio.distanceKm} km`].filter(Boolean).join(" · ") || "Logged"
            : set.weight ? `${set.weight} ${unit} × ${set.reps ?? "–"}` : `${set.reps ?? "–"} reps`}
        </span>)}</div>
        {notes && <small>{notes}</small>}
      </li>)}
    </ol>
    <button type="button" className="lifeos-action button-secondary" onClick={onClose}>Back to workout</button>
  </ModalSheet>;
}
