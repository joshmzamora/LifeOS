"use client";

/**
 * The workout, one exercise at a time: what to lift, two big dials and one button. The next set is already
 * filled in by the coach (lib/gym/gym-coach.ts), so a set done as planned is a single tap. Everything fits
 * one screen. The whole workout, for doing it in any order, and the rarer edits are sheets (gym-workout-sheets.tsx).
 */
import { ArrowLeftRight, Check, ChevronDown, ChevronLeft, ChevronRight, ChartNoAxesColumn, Ellipsis, Minus, Plus, Trophy, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { GymSetList, Rest } from "./gym-set-list";
import { LiftIcon } from "./gym-illustrations";
import { LiftHistory, GymExerciseOptions, GymWorkoutList, type WorkoutEdits } from "@/components/gym-workout-sheets";
import { useHold } from "@/components/hold-menu";
import { TouchClick } from "@/components/touch-click";
import { adjacentLoad, type LoadGrid, afterExercise, coachPlan, planFor, workingIndex, type Stop } from "@/lib/gym/gym-coach";
import { formatWorkoutDuration, isCardioWorkoutExercise, workoutDurationMinutes, type ActiveGymWorkout, type GymExerciseDefinition, type GymSet, type GymState } from "@/lib/gym/gym-model";
import { cardioMinutesInputValue, cardioSecondsFromMinutes, numberFromInput, setBadge, setsToCarryTo, setType } from "@/lib/gym/gym-surface-helpers";
import { readWorkoutPlace, saveWorkoutPlace } from "@/lib/gym/gym-native-preferences";
import { playHaptic } from "@/lib/haptics";
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

interface GymFocusProps {
  listMode?: boolean;
  onToggleMode?(): void;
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
  /** Something to put right, with its button: a removed set, a sync conflict. */
  offer: { text: string; action: string; busy?: boolean; onAction(): void } | null;
  edits: WorkoutEdits;
  onClose(): void;
  onFinish(): void;
  onAddSet(exerciseId: string): void;
  onCompleteSet(exerciseId: string, setId: string, setIndex: number): boolean;
}

const KINDS = { working: "", warmup: ", warm-up", drop: ", drop set", failure: ", to failure" };

/** Keep the Logged confirmation up until the next tap can actually log a set. */
const SAME_TAP_MS = 500;

interface DialProps { grid?: LoadGrid; /** The set being changed. A held button never carries over to the next one. */ owner: string; disabled?: boolean; /** A logged set can't do without this number, so a typed 0 waits: it may become 0.5. */ needed?: boolean; label: string; name: string; value: number | null; step: number; unit?: string; onChange(value: number): void }

/** Tap the sides, hold them to go on, or tap the number to type. */
function Dial({ grid, owner, disabled, needed, label, name, value, step, unit, onChange }: DialProps) {
  const [typing, setTyping] = useState<string | null>(null);
  const repeat = useRef<number | null>(null);
  const typedZero = useRef<(() => void) | null>(null);
  const latest = useRef(value ?? 0);
  useLayoutEffect(() => { latest.current = value ?? 0; }, [value]);
  const shown = `${Math.round((value ?? 0) * 100) / 100}`;
  const stop = () => { if (repeat.current !== null) window.clearTimeout(repeat.current); repeat.current = null; };
  useLayoutEffect(() => stop, [owner, disabled]);
  const nudge = (direction: 1 | -1) => {
    const next = grid ? adjacentLoad(latest.current, direction, grid) : Math.max(0, Math.round((latest.current + direction * step) * 100) / 100);
    if (next === latest.current && value !== null) return;
    latest.current = next;
    typedZero.current = null;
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
      <label data-typing={typing === null ? undefined : typing === "" && value !== null ? "blank" : "on"} data-empty={value === null || undefined}>
        <span className="focus-value" aria-hidden="true">{shown}</span>
        <input aria-label={name} inputMode="decimal" enterKeyHint="done" readOnly={disabled} value={typing ?? (value === null ? "" : shown)}
          onFocus={(event) => {
            // On a phone the first digit replaces the number, without selection handles over it.
            if (matchMedia("(pointer: coarse)").matches) { setTyping(""); return; }
            setTyping(value === null ? "" : shown);
            const input = event.currentTarget;
            requestAnimationFrame(() => input.select());
          }}
          onChange={(event) => { setTyping(event.currentTarget.value); const typed = numberFromInput(event.currentTarget.value); typedZero.current = typed === 0 && needed ? () => onChange(0) : null; if (typed !== null && !typedZero.current) onChange(typed); }}
          onBlur={() => { setTyping(null); typedZero.current?.(); typedZero.current = null; }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        <small>{unit ?? label}</small>
      </label>
      <button type="button" aria-label={`More ${label.toLowerCase()}`} {...side(1)}><Plus size={24} strokeWidth={2.6} aria-hidden="true" /></button>
    </div>
  );
}

const setText = (set: GymSet, cardio: boolean) => cardio ? `${cardioMinutesInputValue(set.cardio?.durationSeconds ?? null) ?? 0} min` : set.weight ? `${Math.round(set.weight * 100) / 100} × ${set.reps ?? "–"}` : `${set.reps ?? 0} reps`;

export function GymFocus({ listMode, onToggleMode, active, state, library, clock, weightStep, record, warning, stop, onStop: setPicked, offer, edits, onClose, onFinish, onAddSet, onCompleteSet }: GymFocusProps) {
  const { exercises } = active;
  const { onUpdateSet } = edits;
  const [sheet, setSheet] = useState<{ kind: "history" } | { kind: "list"; suggested: Stop | null } | { kind: "options"; exerciseId: string; setId: string | null; fromList: boolean } | null>(null);
  const hold = useHold();
  const [landing, setLanding] = useState<string | null>(null);
  /** Still showing the exercise that was just finished. */
  const [leaving, setLeaving] = useState(false);
  // A busy station changes the route through the workout, never its saved order or sets.
  const [resume] = useState(() => readWorkoutPlace(active));
  const picked = stop ?? resume.stop;
  const [deferred, setDeferred] = useState(resume.later);
  // Save the destination before the transition ends, even if the phone
  // suspends the page while the previous exercise is still on screen.
  const [destination, setDestination] = useState<Stop | null>(null);
  const bookmark = destination ?? picked;
  useLayoutEffect(() => {
    saveWorkoutPlace(active.id, bookmark, deferred);
  }, [active.id, bookmark, deferred]);
  const pressedAt = useRef(0);
  const follows = useRef<{ setId: string; sets: string[] } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  const moving = useRef<1 | -1>(1);
  const timer = useRef(0);
  useLayoutEffect(() => () => window.clearTimeout(timer.current), []);

  const firstOpen = exercises.find((exercise) => exercise.sets.some((set) => !set.completed));
  // The picked one can be gone: removed here, or by another device.
  const place = picked ? exercises.findIndex((exercise) => exercise.id === picked.exerciseId) : -1;
  const index = place >= 0 ? place : Math.max(0, exercises.findIndex((exercise) => exercise.id === firstOpen?.id));
  const exercise = exercises[index];
  const definition = library.find((item) => item.id === exercise?.exerciseId);
  const cardio = !!exercise && isCardioWorkoutExercise(exercise, definition);
  const lift = exercise?.exerciseId;
  const grid = lift ? edits.equipment?.[`${state.unit}:${lift}`] : undefined;
  const low = exercise?.targetReps?.min, high = exercise?.targetReps?.max;
  // Turning a weight dial should never scan years of training history.
  const plan = useMemo(() => listMode || !lift || cardio ? null : coachPlan(state.history, lift, state.unit,
    low != null && high != null ? { minReps: low, maxReps: high } : undefined, undefined, grid),
  [state.history, lift, state.unit, cardio, low, high, listMode, grid]);
  const set = exercise?.sets.find((item) => item.id === picked?.setId) ?? exercise?.sets.find((item) => !item.completed) ?? exercise?.sets[exercise.sets.length - 1];
  const setIndex = exercise?.sets.indexOf(set) ?? 0;
  const everything = exercises.length > 0 && exercises.every((item) => item.sets.every((entry) => entry.completed));

  // The next exercise slides in from where it was.
  const shown = useRef(exercise?.id);
  useLayoutEffect(() => {
    if (shown.current === exercise?.id) return;
    shown.current = exercise?.id;
    if (prefersStill() || !stage.current?.animate) return;
    // Move the whole exercise together. Cancel a rapid swipe's previous
    // animation so stale frames cannot cover the selected exercise.
    const slide = stage.current.animate([
      { opacity: .65, transform: `translateX(${moving.current * 24}px)` },
      { opacity: 1, transform: "none" },
    ], motionToken("--t-state"));
    return () => slide?.cancel();
  }, [exercise?.id]);

  function go(to: number, stop?: Stop | null) {
    if (to < 0 || to >= exercises.length) return;
    window.clearTimeout(timer.current);
    setLanding(null);
    setDestination(null);
    setLeaving(false);
    follows.current = null;
    moving.current = to >= index ? 1 : -1;
    setPicked(stop ?? { exerciseId: exercises[to].id, setId: exercises[to].sets.find((item) => !item.completed)?.id ?? exercises[to].sets[0].id });
  }

  const list = sheet?.kind === "list" && (
    <GymWorkoutList later={deferred} active={active} currentId={exercise?.id ?? null} suggested={sheet.suggested?.exerciseId ?? null}
      edits={{ ...edits, onAddExercise: () => { setSheet(null); edits.onAddExercise(); }, onDiscard: () => { setSheet(null); edits.onDiscard(); } }}
      onPick={(id) => { playHaptic("selection"); setSheet(null); go(exercises.findIndex((item) => item.id === id)); }}
      onOptions={(exerciseId) => setSheet({ kind: "options", exerciseId, setId: null, fromList: true })}
      onClose={() => { const { suggested } = sheet; setSheet(null); if (suggested) go(exercises.findIndex((item) => item.id === suggested.exerciseId), suggested); }} />
  );
  const count = exercises.reduce((sum, item) => sum + item.sets.length, 0);
  const logged = exercises.reduce((sum, item) => sum + item.sets.filter(entry => entry.completed).length, 0);
  const elapsed = formatWorkoutDuration(workoutDurationMinutes(active, clock)) + (count ? ` · ${logged}/${count} sets` : "");
  const top = (
    <header className="focus-top">
      <button type="button" className="focus-icon" onClick={onClose} aria-label="Close Gym"><X size={20} aria-hidden="true" /></button>
      <p><strong>{active.name}</strong><small>{active.restEndsAt && logged < count ? <Rest end={active.restEndsAt} fallback={elapsed} /> : elapsed}</small></p>
      {onToggleMode && exercise && <button type="button" className="focus-icon" onClick={onToggleMode} aria-label="Workout list"><ArrowLeftRight size={20} /></button>}
      <button type="button" className="focus-icon" onClick={() => setSheet(exercise && set ? { kind: "options", exerciseId: exercise.id, setId: set.id, fromList: false } : { kind: "list", suggested: null })} aria-label="More"><Ellipsis size={20} aria-hidden="true" /></button>
    </header>
  );
  const notice = warning ? <p data-kind="warning" role="alert">{warning}</p> : offer && (
    <p data-kind="warning" role="status">{offer.text} <button type="button" disabled={offer.busy} onClick={offer.onAction}>{offer.action}</button></p>
  );

  if (listMode && onToggleMode && exercise && set) return (
    <GymSetList active={active} state={state} library={library} clock={clock} edits={edits} stop={picked}
      notice={notice} record={record} onClose={onClose} onFinish={onFinish} onAddSet={onAddSet}
      onStop={setPicked} onCompleteSet={onCompleteSet} onFocusMode={onToggleMode} />
  );

  if (!exercise || !set) return (
    <section className="gym-surface_shell gym-focus" aria-label="Active workout" data-lifeos-haptic="manual">
      {top}
      <div className="focus-empty">{notice}<h2>What are you starting with?</h2><p>Add exercises as you go.</p></div>
      <footer className="focus-foot">
        <button type="button" className="focus-log" onClick={edits.onAddExercise}>Add an exercise</button>
        <div className="focus-more"><button type="button" className="focus-finish" onClick={edits.onDiscard}>Discard workout</button></div>
      </footer>
      {list}
    </section>
  );
  const alternative = [...exercises.slice(index + 1), ...exercises.slice(0, index)]
    .find(item => item.sets.some(entry => !entry.completed));
  function postpone() {
    if (!alternative || landing || leaving) return;
    setDeferred(previous => [...previous.filter(id => id !== exercise.id && id !== alternative.id), exercise.id]);
    playHaptic("selection");
    go(exercises.indexOf(alternative));
  }
  const patch = (change: Partial<GymSet>) => onUpdateSet(exercise.id, set.id, change);
  // Decided once per set, or a weight on its way past another set's would take that one along.
  const setWeight = (weight: number) => {
    if (follows.current?.setId !== set.id) follows.current = { setId: set.id, sets: setsToCarryTo(exercise, set.id) };
    onUpdateSet(exercise.id, set.id, { weight }, follows.current.sets);
  };
  // The advice is about these numbers. Once they are yours, it has nothing to add.
  const working = workingIndex(exercise, set.id);
  const advice = plan && working >= 0 ? planFor(plan, working) : null;
  const agrees = plan?.kind === "first" ? !set.completed : advice && advice.reps === set.reps && (advice.weight ?? 0) === (set.weight ?? 0);

  function press() {
    // Whether or not anything moves on this phone.
    if (Date.now() - pressedAt.current < SAME_TAP_MS) return;
    pressedAt.current = Date.now();
    if (everything) { onFinish(); return; }
    const here = { exerciseId: exercise.id, setId: set.id };
    if (set.completed) { undo(); return; }
    if (!onCompleteSet(exercise.id, set.id, setIndex)) { pressedAt.current = 0; return; }
    follows.current = null;
    setLanding(set.id);
    // As it will be once this set counts.
    advance({ exercises: exercises.map((item) => item.id !== exercise.id ? item : { ...item, sets: item.sets.map((entry) => entry.id === set.id ? { ...entry, completed: true } : entry) }) }, here);
  }
  /** On to the next set, the next exercise, or the question which. */
  function advance(after: Pick<ActiveGymWorkout, "exercises">, here: Stop) {
    let { stop: next, ask } = afterExercise(after, here);
    const current = after.exercises.find(item => item.id === here.exerciseId);
    if (current && current.sets.every(entry => entry.completed)) {
      const back = deferred.map(id => after.exercises.find(item => item.id === id && item.sets.some(entry => !entry.completed))).find(Boolean);
      const partner = current.supersetGroup && after.exercises.some(item => item.supersetGroup === current.supersetGroup && item.sets.some(entry => !entry.completed) && !deferred.includes(item.id));
      if (back && !partner) {
        next = { exerciseId: back.id, setId: back.sets.find(entry => !entry.completed)!.id };
        setDeferred(previous => previous.filter(id => id !== back.id));
        ask = false;
      }
    }
    const stays = !next || next.exerciseId === exercise.id;
    // The next set of the same exercise is ready at once. Another exercise waits until this one has landed.
    setPicked(stays ? next ?? here : here);
    setDestination(stays ? null : next);
    setLeaving(!stays);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setLanding(null);
      setLeaving(false);
      if (ask) setSheet({ kind: "list", suggested: next });
      else if (!stays) go(exercises.findIndex((item) => item.id === next?.exerciseId), next);
      // The question waits even when nothing moves, or a second tap would answer it.
    }, SAME_TAP_MS);
  }
  function removeSet(exerciseId: string, setId: string) {
    const from = exercises.find((item) => item.id === exerciseId);
    const removed = from?.sets.find((item) => item.id === setId);
    edits.onRemoveSet(exerciseId, setId);
    if (!from || !removed || removed.completed || from.sets.length < 2) return;
    const after = { exercises: exercises.map((item) => item.id !== exerciseId ? item : { ...item, sets: item.sets.filter((entry) => entry.id !== setId) }) };
    // Leaving out the last open one finishes the exercise.
    if (exerciseId === exercise.id && after.exercises[index].sets.every((entry) => entry.completed)) advance(after, { exerciseId, setId });
  }
  function removeExercise(exerciseId: string) {
    // Not back to the list, which would cover the Undo.
    setSheet(null);
    if (exerciseId === exercise.id) {
      const near = exercises[index + 1] ?? exercises[index - 1];
      setPicked(near?.sets.some((entry) => !entry.completed) ? { exerciseId: near.id, setId: "" } : null);
    }
    edits.onRemoveExercise(exerciseId);
  }
  function undo() {
    onCompleteSet(exercise.id, set.id, setIndex);
    setPicked({ exerciseId: exercise.id, setId: set.id });
  }

  const options = sheet?.kind === "options" && (
    <GymExerciseOptions active={active} exerciseId={sheet.exerciseId} setId={sheet.setId} history={state.history} library={library} edits={{ ...edits, onRemoveSet: removeSet, onRemoveExercise: removeExercise, onSwapExercise: item => { setSheet(null); edits.onSwapExercise(item); } }}
      onClose={() => setSheet(sheet.fromList ? { kind: "list", suggested: null } : null)} />
  );

  return (
    <section className="gym-surface_shell gym-focus" aria-label="Active workout" data-lifeos-haptic="manual">
      {top}
      <div className="focus-story" role="progressbar" aria-label="Workout progress" aria-valuemin={0}
        aria-valuemax={count} aria-valuenow={logged}>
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
            <button type="button" className="focus-place" aria-label={`Exercise ${index + 1} of ${exercises.length}. All exercises`} onClick={() => setSheet({ kind: "list", suggested: null })}><LiftIcon id={exercise.exerciseId} muscle={definition?.muscle} />{index + 1} of {exercises.length}{definition ? ` · ${definition.muscle}` : ""}<ChevronDown size={15} aria-hidden="true" /></button>
            <h2 data-long={exercise.name.length > 18 || undefined}>
              <button type="button" aria-haspopup="dialog" title="Exercise history" onClick={() => { playHaptic("selection"); setSheet({ kind: "history" }); }}>
                {exercise.name}<ChartNoAxesColumn size={17} aria-hidden="true" />
              </button>
            </h2>
          </div>
          <button type="button" className="focus-icon" disabled={index === exercises.length - 1} onClick={() => go(index + 1)} aria-label="Next exercise"><ChevronRight size={22} aria-hidden="true" /></button>
        </div>
        <div className="focus-coach">
          {notice ? notice
            : record && prefersStill() ? <p data-kind="up" role="status">New record: {record.split(" · ")[1] ?? record}</p> : agrees && <p data-kind={plan!.kind}>{plan!.line}</p>}
          {plan?.last && <small>Last time {plan.last}</small>}
          {exercise.notes && <small className="focus-note">{exercise.notes}</small>}
        </div>
        <div className="focus-dials">
          {cardio ? <>
            <Dial owner={set.id} disabled={leaving} needed={set.completed} label="Minutes" name={`${exercise.name} minutes`} value={cardioMinutesInputValue(set.cardio?.durationSeconds ?? null)} step={1}
              onChange={(minutes) => patch({ cardio: { distanceKm: null, ...set.cardio, durationSeconds: cardioSecondsFromMinutes(minutes) } })} />
            <Dial owner={set.id} disabled={leaving} label="Distance" name={`${exercise.name} distance`} value={set.cardio?.distanceKm ?? null} step={.25} unit="km"
              onChange={(distanceKm) => patch({ cardio: { durationSeconds: null, ...set.cardio, distanceKm } })} />
          </> : <>
            <Dial owner={set.id} disabled={leaving} label="Weight" name={`${exercise.name} weight`} value={set.weight} step={weightStep} grid={grid} unit={state.unit} onChange={setWeight} />
            <Dial owner={set.id} disabled={leaving} needed={set.completed} label="Reps" name={`${exercise.name} reps`} value={set.reps} step={1} onChange={(reps) => patch({ reps: Math.round(reps) })} />
          </>}
        </div>
        <div className="focus-sets" role="group" aria-label="Sets">
          {exercise.sets.map((item, at) => (
            <button key={item.id} type="button" aria-pressed={item.id === set.id} data-done={item.completed || undefined} data-landing={landing === item.id || undefined}
              aria-label={`Set ${at + 1}, ${setText(item, cardio)}${KINDS[setType(item)]}${item.completed ? ", done" : ""}`} {...hold(() => setSheet({ kind: "options", exerciseId: exercise.id, setId: item.id, fromList: false }))}
              onClick={() => { playHaptic("selection"); go(index, { exerciseId: exercise.id, setId: item.id }); }}>
              {item.completed ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : <span>{setBadge(item, at)}</span>}{setText(item, cardio)}
            </button>
          ))}
          <button type="button" aria-label="Add a set" onClick={() => { onAddSet(exercise.id); setPicked({ exerciseId: exercise.id, setId: "" }); }}><Plus size={17} aria-hidden="true" /></button>
        </div>
      </div>

      <footer className="focus-foot">
          <button type="button" className="focus-log" data-landing={landing ? "" : undefined} data-done={set.completed && !everything && !landing ? "" : undefined} onClick={press}
          onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }}>
          {landing ? <><Check size={24} strokeWidth={3} aria-hidden="true" />Logged</> : everything ? "Finish workout" : set.completed ? "Undo this set" : `Log set ${setIndex + 1}`}
          {!landing && !everything && <TouchClick />}
        </button>
        <div className="focus-more">
          <button type="button" className="focus-finish" onClick={() => setSheet({ kind: "list", suggested: null })}><ArrowLeftRight size={15} aria-hidden="true" />{exercises.length > 1 ? "Do another" : "Add another"}</button>
          {alternative && !set.completed && <button type="button" className="focus-finish" onClick={postpone} aria-label="Do later" title="Return after the next exercise">Do later</button>}
          {everything ? <button type="button" className="focus-finish" onClick={undo}>Undo set {setIndex + 1}</button>
            : <button type="button" className="focus-finish" onClick={onFinish}>Finish early</button>}
        </div>
      </footer>

      {record && !prefersStill() && (
        <div className="focus-record" role="status" key={record}>
          <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
          <p><Trophy size={34} aria-hidden="true" /><strong>New record</strong><span>{record.split(" · ")[1] ?? record}</span></p>
        </div>
      )}
      {list}
      {options}
      {sheet?.kind === "history" && <LiftHistory exercise={exercise} lift={definition} history={state.history} unit={state.unit} onClose={() => setSheet(null)} />}
    </section>
  );
}
