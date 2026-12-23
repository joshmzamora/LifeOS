"use client";

/**
 * The workout, one exercise at a time: what to lift, two big dials and one button. The next set is already
 * filled in by the coach (lib/gym/gym-coach.ts), so a set done as planned is a single tap. Everything fits
 * one screen. The list with every set, notes and reordering is one button away (gym-active-workout-view.tsx).
 */
import { Check, ChevronLeft, ChevronRight, LayoutList, Minus, Plus, Trophy, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { RollingNumber } from "@/components/rolling-number";
import { coachPlan, nextStop, planFor, workingIndex, type Stop } from "@/lib/gym/gym-coach";
import { formatWorkoutDuration, isCardioWorkoutExercise, workoutDurationMinutes, type ActiveGymWorkout, type GymExerciseDefinition, type GymSet, type GymState } from "@/lib/gym/gym-model";
import { cardioMinutesInputValue, cardioSecondsFromMinutes, numberFromInput } from "@/lib/gym/gym-surface-helpers";
import { playHaptic } from "@/lib/haptics";
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

interface GymFocusProps {
  active: ActiveGymWorkout;
  state: GymState;
  library: GymExerciseDefinition[];
  clock: number;
  weightStep: number;
  /** "Weight PR · 105 lb × 8", for a moment after it happened. */
  record: string | null;
  warning: string | null;
  /** The set on screen, or null for the first open one. */
  stop: Stop | null;
  onStop(stop: Stop | null): void;
  onClose(): void;
  onList(): void;
  onFinish(): void;
  onAddSet(exerciseId: string): void;
  onUpdateSet(exerciseId: string, setId: string, patch: Partial<GymSet>): void;
  onCompleteSet(exerciseId: string, setId: string, setIndex: number): boolean;
}

/** Long enough to see the set land before the next one slides in. */
const LAND_MS = 420;

interface DialProps { /** The set being changed. A held button never carries over to the next one. */ owner: string; disabled?: boolean; label: string; name: string; value: number | null; step: number; unit?: string; onChange(value: number): void }

/** Tap the sides, hold them to go on, or tap the number to type. */
function Dial({ owner, disabled, label, name, value, step, unit, onChange }: DialProps) {
  const [typing, setTyping] = useState<string | null>(null);
  const repeat = useRef<number | null>(null);
  const latest = useRef(value ?? 0);
  useLayoutEffect(() => { latest.current = value ?? 0; }, [value]);
  const shown = `${Math.round((value ?? 0) * 100) / 100}`;
  const stop = () => { if (repeat.current !== null) window.clearTimeout(repeat.current); repeat.current = null; };
  useLayoutEffect(() => stop, [owner, disabled]);
  const nudge = (direction: 1 | -1) => {
    const next = Math.max(0, Math.round((latest.current + direction * step) * 100) / 100);
    if (next === latest.current && value !== null) return;
    latest.current = next;
    playHaptic("selection");
    if (typing !== null) setTyping(`${next}`);
    onChange(next);
  };
  const press = useRef(nudge);
  useLayoutEffect(() => { press.current = nudge; });
  const side = (direction: 1 | -1) => ({
    onPointerDown(event: ReactPointerEvent) {
      if (event.button !== 0 || disabled) return;
      stop();
      nudge(direction);
      let wait = 380;
      const again = () => { press.current(direction); wait = Math.max(55, wait * .8); repeat.current = window.setTimeout(again, wait); };
      repeat.current = window.setTimeout(again, wait);
    },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    // The keyboard and screen readers click without a pointer.
    onClick(event: { detail: number }) { if (event.detail === 0 && !disabled) nudge(direction); },
  });
  return (
    <div className="focus-dial" role="group" aria-label={label}>
      <button type="button" aria-label={`Less ${label.toLowerCase()}`} {...side(-1)}><Minus size={24} strokeWidth={2.6} aria-hidden="true" /></button>
      <label data-typing={typing !== null || undefined} data-empty={value === null || undefined}>
        <RollingNumber value={shown} />
        <input aria-label={name} inputMode="decimal" enterKeyHint="done" readOnly={disabled} value={typing ?? (value === null ? "" : shown)}
          onFocus={(event) => { setTyping(value === null ? "" : shown); const input = event.currentTarget; requestAnimationFrame(() => input.select()); }}
          onChange={(event) => { setTyping(event.currentTarget.value); const typed = numberFromInput(event.currentTarget.value); if (typed !== null) onChange(typed); }}
          onBlur={() => setTyping(null)} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        <small>{unit ?? label}</small>
      </label>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} {...side(1)}><Plus size={24} strokeWidth={2.6} aria-hidden="true" /></button>
    </div>
  );
}

const setText = (set: GymSet, cardio: boolean) => cardio ? `${cardioMinutesInputValue(set.cardio?.durationSeconds ?? null) ?? 0} min` : set.weight ? `${Math.round(set.weight * 100) / 100} × ${set.reps ?? "–"}` : `${set.reps ?? 0} reps`;

export function GymFocus({ active, state, library, clock, weightStep, record, warning, stop: picked, onStop: setPicked, onClose, onList, onFinish, onAddSet, onUpdateSet, onCompleteSet }: GymFocusProps) {
  const { exercises } = active;
  const [landing, setLanding] = useState<string | null>(null);
  /** Still showing the exercise that was just finished. */
  const [leaving, setLeaving] = useState(false);
  const pressedAt = useRef(0);
  const follows = useRef<{ setId: string; sets: string[] } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const moving = useRef<1 | -1>(1);
  const timer = useRef(0);
  useLayoutEffect(() => () => window.clearTimeout(timer.current), []);

  const firstOpen = exercises.find((exercise) => exercise.sets.some((set) => !set.completed));
  const index = Math.max(0, exercises.findIndex((exercise) => exercise.id === (picked?.exerciseId ?? firstOpen?.id)));
  const exercise = exercises[index];
  const set = exercise?.sets.find((item) => item.id === picked?.setId) ?? exercise?.sets.find((item) => !item.completed) ?? exercise?.sets[exercise.sets.length - 1];
  const setIndex = exercise?.sets.indexOf(set) ?? 0;
  const everything = exercises.length > 0 && exercises.every((item) => item.sets.every((entry) => entry.completed));

  // The next exercise slides in from where it was.
  const shown = useRef(exercise?.id);
  useLayoutEffect(() => {
    if (shown.current === exercise?.id) return;
    shown.current = exercise?.id;
    if (prefersStill() || !stage.current?.animate) return;
    for (const [order, part] of [...stage.current.children].entries()) {
      part.animate([{ opacity: 0, transform: `translateX(${moving.current * 70}px)` }, { opacity: 1, transform: "none" }], { ...motionToken("--t-spring", "--spring"), delay: order * 35, fill: "backwards" });
    }
  }, [exercise?.id]);

  if (!exercise || !set) return null;
  const definition = library.find((item) => item.id === exercise.exerciseId);
  const cardio = isCardioWorkoutExercise(exercise, definition);
  const plan = cardio ? null : coachPlan(state.history, exercise.exerciseId, state.unit, exercise.targetReps && { minReps: exercise.targetReps.min, maxReps: exercise.targetReps.max });
  const patch = (change: Partial<GymSet>) => onUpdateSet(exercise.id, set.id, change);
  /** A new weight is meant for the sets after this one too, except ones that were already different. */
  const setWeight = (weight: number) => {
    if (follows.current?.setId !== set.id) {
      follows.current = { setId: set.id, sets: exercise.sets.slice(setIndex + 1).filter((later) => !later.completed && later.weight === set.weight && (later.type ?? "working") === (set.type ?? "working")).map(({ id }) => id) };
    }
    patch({ weight });
    for (const id of follows.current.sets) onUpdateSet(exercise.id, id, { weight });
  };
  // The advice is about these numbers. Once they are yours, it has nothing to add.
  const advice = plan && workingIndex(exercise, set.id) >= 0 ? planFor(plan, workingIndex(exercise, set.id)) : null;
  const agrees = plan?.kind === "first" ? !set.completed : advice && advice.reps === set.reps && (advice.weight ?? 0) === (set.weight ?? 0);

  function go(to: number, stop?: Stop | null) {
    if (to < 0 || to >= exercises.length) return;
    window.clearTimeout(timer.current);
    setLanding(null);
    setLeaving(false);
    follows.current = null;
    moving.current = to >= index ? 1 : -1;
    setPicked(stop ?? { exerciseId: exercises[to].id, setId: exercises[to].sets.find((item) => !item.completed)?.id ?? exercises[to].sets[0].id });
  }

  function press() {
    // A second tap means the same set, whether or not anything moves on this phone.
    if (Date.now() - pressedAt.current < 400) return;
    pressedAt.current = Date.now();
    if (everything) { onFinish(); return; }
    const here = { exerciseId: exercise.id, setId: set.id };
    if (set.completed) { undo(); return; }
    if (!onCompleteSet(exercise.id, set.id, setIndex)) { pressedAt.current = 0; return; }
    // As it will be once this set counts.
    const after = { exercises: exercises.map((item) => item.id !== exercise.id ? item : { ...item, sets: item.sets.map((entry) => entry.id === set.id ? { ...entry, completed: true } : entry) }) };
    const next = nextStop(after, here);
    const stays = !next || next.exerciseId === exercise.id;
    follows.current = null;
    // The next set of the same exercise is ready at once. Another exercise waits until this one has landed.
    setPicked(stays ? next ?? here : here);
    setLanding(set.id);
    setLeaving(!stays);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setLanding(null);
      setLeaving(false);
      if (!stays) go(exercises.findIndex((item) => item.id === next.exerciseId), next);
    }, prefersStill() ? 0 : LAND_MS);
  }
  function undo() {
    onCompleteSet(exercise.id, set.id, setIndex);
    setPicked({ exerciseId: exercise.id, setId: set.id });
  }

  return (
    <section className="gym-surface_shell gym-focus" aria-label="Active workout" data-lifeos-haptic="manual">
      <header className="focus-top">
        <button type="button" className="focus-icon" onClick={onClose} aria-label="Close Gym"><X size={20} aria-hidden="true" /></button>
        <p><strong>{active.name}</strong><small>{formatWorkoutDuration(workoutDurationMinutes(active, clock))}</small></p>
        <button type="button" className="focus-icon" onClick={onList} aria-label="All exercises"><LayoutList size={20} aria-hidden="true" /></button>
      </header>
      <div className="focus-story" role="progressbar" aria-label="Workout progress" aria-valuemin={0}
        aria-valuemax={exercises.reduce((sum, item) => sum + item.sets.length, 0)} aria-valuenow={exercises.reduce((sum, item) => sum + item.sets.filter((entry) => entry.completed).length, 0)}>
        {exercises.map((item, at) => <i key={item.id} data-current={at === index || undefined} style={{ flexGrow: item.sets.length }}><b style={{ transform: `scaleX(${item.sets.filter((entry) => entry.completed).length / item.sets.length})` }} /></i>)}
      </div>
      <div className="focus-stage" ref={stage}
        onPointerDown={(event) => { swipe.current = event.pointerType === "touch" && !(event.target as Element).closest(".focus-dial, .focus-sets") ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null; }}
        onPointerCancel={() => { swipe.current = null; }}
        onPointerUp={(event) => {
          const start = swipe.current;
          swipe.current = null;
          if (!start || start.id !== event.pointerId) return;
          const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) { playHaptic("selection"); go(index + (dx < 0 ? 1 : -1)); }
        }}>
        <div className="focus-title">
          <button type="button" className="focus-icon" disabled={index === 0} onClick={() => go(index - 1)} aria-label="Previous exercise"><ChevronLeft size={22} aria-hidden="true" /></button>
          <div>
            <small>{index + 1} of {exercises.length}{definition ? ` · ${definition.muscle}` : ""}</small>
            <h2>{exercise.name}</h2>
          </div>
          <button type="button" className="focus-icon" disabled={index === exercises.length - 1} onClick={() => go(index + 1)} aria-label="Next exercise"><ChevronRight size={22} aria-hidden="true" /></button>
        </div>
        <div className="focus-coach">
          {warning ? <p data-kind="warning" role="alert">{warning}</p>
            : record && prefersStill() ? <p data-kind="up" role="status">New record: {record.split(" · ")[1] ?? record}</p> : agrees && <p data-kind={plan!.kind}>{plan!.line}</p>}
          {plan?.last && <small>Last time {plan.last}</small>}
        </div>
        <div className="focus-dials">
          {cardio ? <>
            <Dial owner={set.id} disabled={leaving} label="Minutes" name={`${exercise.name} minutes`} value={cardioMinutesInputValue(set.cardio?.durationSeconds ?? null)} step={1}
              onChange={(minutes) => patch({ cardio: { distanceKm: null, ...set.cardio, durationSeconds: cardioSecondsFromMinutes(minutes) } })} />
            <Dial owner={set.id} disabled={leaving} label="Distance" name={`${exercise.name} distance`} value={set.cardio?.distanceKm ?? null} step={.25} unit="km"
              onChange={(distanceKm) => patch({ cardio: { durationSeconds: null, ...set.cardio, distanceKm } })} />
          </> : <>
            <Dial owner={set.id} disabled={leaving} label="Weight" name={`${exercise.name} weight`} value={set.weight} step={weightStep} unit={state.unit} onChange={setWeight} />
            <Dial owner={set.id} disabled={leaving} label="Reps" name={`${exercise.name} reps`} value={set.reps} step={1} onChange={(reps) => patch({ reps: Math.round(reps) })} />
          </>}
        </div>
        <div className="focus-sets" role="group" aria-label="Sets">
          {exercise.sets.map((item, at) => (
            <button key={item.id} type="button" aria-pressed={item.id === set.id} data-done={item.completed || undefined} data-landing={landing === item.id || undefined}
              aria-label={`Set ${at + 1}, ${setText(item, cardio)}${item.completed ? ", done" : ""}`} onClick={() => { playHaptic("selection"); go(index, { exerciseId: exercise.id, setId: item.id }); }}>
              {item.completed ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : <span>{at + 1}</span>}{setText(item, cardio)}
            </button>
          ))}
          <button type="button" aria-label="Add a set" onClick={() => { onAddSet(exercise.id); setPicked({ exerciseId: exercise.id, setId: "" }); }}><Plus size={17} aria-hidden="true" /></button>
        </div>
      </div>

      <footer className="focus-foot">
          <button type="button" className="focus-log" data-landing={landing ? "" : undefined} data-done={set.completed && !everything && !landing ? "" : undefined} onClick={press}
          onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }}>
          {landing ? <><Check size={24} strokeWidth={3} aria-hidden="true" />Logged</> : everything ? "Finish workout" : set.completed ? "Undo this set" : `Log set ${setIndex + 1}`}
        </button>
        {everything ? <button type="button" className="focus-finish" onClick={undo}>Undo set {setIndex + 1}</button>
          : <button type="button" className="focus-finish" onClick={onFinish}>Finish early</button>}
      </footer>

      {record && !prefersStill() && (
        <div className="focus-record" role="status" key={record}>
          <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
          <p><Trophy size={34} aria-hidden="true" /><strong>New record</strong><span>{record.split(" · ")[1] ?? record}</span></p>
        </div>
      )}
    </section>
  );
}
