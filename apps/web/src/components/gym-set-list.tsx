"use client";

import { ArrowDownToLine, Check, ChevronDown, Ellipsis, Plus, Timer } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ActiveGymWorkout, GymExerciseDefinition, GymSet, GymState, GymWorkoutExercise } from "@/lib/gym/gym-model";
import { completedSetCount, formatWorkoutDuration, isCardioWorkoutExercise, workoutDurationMinutes } from "@/lib/gym/gym-model";
import { cardioDurationLabel, cardioMinutesInputValue, cardioSecondsFromMinutes, numberFromInput, previousSetDisplayLabel, setBadge, setsToCarryTo, supersetLabel } from "@/lib/gym/gym-surface-helpers";
import { matchingSet } from "@/lib/gym/gym-training";
import { LiftIcon } from "./gym-illustrations";
import { GymExerciseOptions, GymWorkoutList, LiftHistory, type WorkoutEdits } from "./gym-workout-sheets";
import { TouchClick } from "./touch-click";
import { nextStop, type Stop } from "@/lib/gym/gym-coach";

interface Props {
  active: ActiveGymWorkout;
  state: GymState;
  library: GymExerciseDefinition[];
  clock: number;
  edits: WorkoutEdits;
  stop: Stop | null;
  notice: ReactNode;
  record: string | null;
  onClose(): void;
  onFinish(): void;
  onAddSet(id: string): void;
  onCompleteSet(id: string, set: string, index: number): boolean;
  onStop(stop: Stop): void;
  onFocusMode(): void;
}

export function Rest({ end, fallback = null }: { end: number; fallback?: ReactNode }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer = 0;
    function tick() {
      const time = Date.now();
      setNow(time);
      if (time < end && !document.hidden) timer = window.setTimeout(tick, Math.min(1000, end - time));
    }
    const resume = () => { clearTimeout(timer); tick(); };
    tick();
    document.addEventListener("visibilitychange", resume);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", resume); };
  }, [end]);
  const seconds = Math.ceil((end - now) / 1000);
  return seconds > 0 ? <span className="log-rest"><Timer size={14} aria-hidden="true" />Rest {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span> : fallback;
}

function Field({ name, value, whole, change }: { name: string; value: number | null; whole?: boolean; change(value: number | null): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <input aria-label={name} inputMode={whole ? "numeric" : "decimal"} enterKeyHint="done" placeholder="–"
    value={draft ?? value ?? ""} onFocus={event => event.currentTarget.select()}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
    onChange={event => {
      const raw = event.currentTarget.value;
      if (!(whole ? /^\d*$/ : /^\d*(?:[.,]\d*)?$/).test(raw)) return;
      setDraft(raw);
      const number = numberFromInput(raw);
      if (number !== null || raw === "") change(number);
    }} onBlur={() => setDraft(null)} />;
}

type Sheet = { kind: "all" } | { kind: "history"; id: string } | { kind: "edit"; id: string; set: string | null };
type Actions = Pick<Props, "edits" | "onAddSet" | "onCompleteSet" | "onStop"> & { advance(here: Stop): void; open(sheet: Sheet): void };

// Keep edits local to one exercise. Read the latest controller only inside events.
const LiftRows = memo(function LiftRows({ exercise, upcoming, definition, unit, last, group, controller }: {
  exercise: GymWorkoutExercise; upcoming?: string; definition?: GymExerciseDefinition; unit: string;
  last?: GymWorkoutExercise; group: string | null; controller: { current: Actions };
}) {
  const cardio = isCardioWorkoutExercise(exercise, definition);
  const lastTap = useRef({ id: "", at: 0 });
  const [copy, setCopy] = useState<{ id: string; weight: number | null; reps: number | null } | null>(null);
  const carry = useRef<{ id: string; sets: string[] } | null>(null);
  return <section className="log-lift" aria-label={exercise.name} data-exercise={exercise.id}>
    <header>
      <button type="button" onClick={() => controller.current.open({ kind: "history", id: exercise.id })}>
        <LiftIcon id={exercise.exerciseId} muscle={definition?.muscle} />
        <span><strong>{exercise.name}</strong><small>{[group, definition?.equipment, definition?.muscle].filter(Boolean).join(" · ")}</small></span>
      </button>
      <button type="button" aria-label={`Options for ${exercise.name}`} onClick={() => controller.current.open({ kind: "edit", id: exercise.id, set: null })}><Ellipsis size={22} /></button>
    </header>
    {exercise.notes && <p>{exercise.notes}</p>}
    <div className="log-line log-labels" aria-hidden="true"><span>Set</span><span>Last</span><span>{cardio ? "Min" : unit}</span><span>{cardio ? "Km" : "Reps"}</span><span>Done</span></div>
    {exercise.sets.map((set, i) => {
      const index = i + 1;
      const prior = last && matchingSet(last.sets, exercise.sets, i);
      const patch = (change: Partial<GymSet>, following?: string[]) => {
        setCopy(null);
        controller.current.edits.onUpdateSet(exercise.id, set.id, change, following);
      };
      const name = `${exercise.name} set ${index}`;
      const copied = copy?.id === set.id && set.weight === prior?.weight && set.reps === prior?.reps;
      return <div className="log-line" data-set={set.id} data-next={upcoming === set.id || undefined} key={set.id} data-logged={set.completed || undefined}>
        <button type="button" aria-label={`${name} options`} onClick={() => controller.current.open({ kind: "edit", id: exercise.id, set: set.id })}>{setBadge(set, i)}</button>
        {!cardio && !set.completed && prior?.reps && (copied || prior.weight !== set.weight || prior.reps !== set.reps) ?
          <button type="button" className="log-copy" aria-label={copied ? "Undo copy for " + name : "Copy last " + previousSetDisplayLabel(prior) + " to " + name}
            onClick={() => {
              carry.current = null;
              const source = copied ? copy : prior;
              setCopy(copied ? null : { id: set.id, weight: set.weight, reps: set.reps });
              controller.current.edits.onUpdateSet(exercise.id, set.id, { weight: source.weight, reps: source.reps });
            }}>{copied ? "Undo" : previousSetDisplayLabel(prior)}</button> :
        <small>{cardio && prior?.cardio?.durationSeconds ? cardioDurationLabel(prior.cardio.durationSeconds) : previousSetDisplayLabel(prior)}</small>}
        {cardio ? <>
          <Field name={name + " minutes"} value={cardioMinutesInputValue(set.cardio?.durationSeconds)} change={minutes => patch({ cardio: { distanceKm: null, ...set.cardio, durationSeconds: cardioSecondsFromMinutes(minutes) } })} />
          <Field name={name + " distance"} value={set.cardio?.distanceKm ?? null} change={distanceKm => patch({ cardio: { durationSeconds: null, ...set.cardio, distanceKm } })} />
        </> : <>
          <Field name={name + " weight"} value={set.weight} change={weight => {
            if (carry.current?.id !== set.id) carry.current = { id: set.id, sets: setsToCarryTo(exercise, set.id) };
            patch({ weight }, set.completed ? undefined : carry.current.sets.filter(id => exercise.sets.some(s => s.id === id && !s.completed)));
          }} />
          <Field name={name + " reps"} value={set.reps} whole change={reps => patch({ reps })} />
        </>}
        <button type="button" className="log-check" aria-label={`${set.completed ? "Undo" : "Log"} set ${index}`} aria-pressed={set.completed}
          onKeyDown={event => { if (event.repeat) event.preventDefault(); }}
          onClick={() => {
            const at = Date.now();
            if (lastTap.current.id === set.id && at - lastTap.current.at < 500) return;
            carry.current = null;
            const actions = controller.current;
            if (actions.onCompleteSet(exercise.id, set.id, i) || set.completed) {
              lastTap.current = { id: set.id, at };
              setCopy(null);
              const here = { exerciseId: exercise.id, setId: set.id };
              if (set.completed) actions.onStop(here);
              else actions.advance(here);
            }
          }}><Check size={19} strokeWidth={3} aria-hidden="true" /><TouchClick /></button>
      </div>;
    })}
    <button type="button" className="log-add" onClick={() => controller.current.onAddSet(exercise.id)}><Plus size={16} aria-hidden="true" />Add set</button>
  </section>;
});

export function GymSetList({ active, state, library, clock, notice, record, onFocusMode, onFinish, onClose, stop, ...actions }: Props) {
  const [sheet, open] = useState<Sheet | null>(null);
  const controller = useRef<Actions>({ ...actions, open, advance: actions.onStop });
  useLayoutEffect(() => {
    controller.current = { ...actions, open, advance(here) {
      // The click still sees the pre-log snapshot. Route using the just-checked set.
      const exercises = active.exercises.map(item => item.id !== here.exerciseId ? item : {
        ...item, sets: item.sets.map(set => set.id === here.setId ? { ...set, completed: true } : set),
      });
      actions.onStop(nextStop({ exercises }, here) ?? here);
    } };
  }, [actions, active]);
  const body = useRef<HTMLDivElement>(null);
  const reveal = (id: string) => {
    const target = Array.from(body.current?.querySelectorAll<HTMLElement>("[data-exercise]") ?? []).find(node => node.dataset.exercise === id);
    target?.scrollIntoView?.({ block: "start" });
  };
  function revealSet(id: string, focus = false) {
    const row = Array.from(body.current?.querySelectorAll<HTMLElement>("[data-set]") ?? []).find(node => node.dataset.set === id);
    row?.scrollIntoView?.({ block: "center" });
    if (focus) row?.querySelector<HTMLButtonElement>(".log-check")?.focus({ preventScroll: true });
  }
  const jump = stop?.exerciseId;
  const previousJump = useRef<string | undefined | null>(null);
  useLayoutEffect(() => {
    if (previousJump.current === null && stop?.setId) revealSet(stop.setId);
    else if (jump && jump !== previousJump.current && !stop?.setId) reveal(jump);
    previousJump.current = jump;
  }, [jump, stop?.setId]);
  const previous = useMemo(() => {
    const result = new Map<string, GymWorkoutExercise>();
    for (const log of state.history) for (const item of log.exercises) {
      if (!result.has(item.exerciseId) && item.sets.some(set => set.completed)) result.set(item.exerciseId, item);
    }
    return result;
  }, [state.history]);
  const count = active.exercises.reduce((n, exercise) => n + exercise.sets.length, 0);
  const done = completedSetCount(active);
  const chosen = active.exercises.find(item => item.id === jump);
  const upcoming = chosen?.sets.some(set => !set.completed) ? chosen : active.exercises.find(item => item.sets.some(set => !set.completed));
  const target = upcoming?.sets.find(set => set.id === stop?.setId && !set.completed) ?? upcoming?.sets.find(set => !set.completed);
  const selected = sheet && sheet.kind !== "all" ? active.exercises.find(item => item.id === sheet.id) : undefined;
  const close = () => open(null);
  const edits = { ...actions.edits, onAddExercise: () => { close(); actions.edits.onAddExercise(); },
    onDiscard: () => { close(); actions.edits.onDiscard(); },
    onSwapExercise: (item: GymWorkoutExercise) => { close(); actions.edits.onSwapExercise(item); } };
  return <section className="gym-surface_shell gym-log" aria-label="Active workout" data-lifeos-haptic="manual">
    <div className="log-head">
      <header>
        <button type="button" aria-label="Close Gym" onClick={onClose}><ChevronDown size={23} /></button>
        <div><h2>{active.name}</h2><small>{formatWorkoutDuration(workoutDurationMinutes(active, clock))} · {done}/{count} sets</small></div>
        <button type="button" className="button-primary" onClick={onFinish} aria-label="Finish workout">Finish</button>
      </header>
      <div className="gym-meter" role="progressbar" aria-label="Workout progress" aria-valuenow={done} aria-valuemin={0} aria-valuemax={count || 1}><b style={{ transform: `scaleX(${done / (count || 1)})` }} /></div>
      <div className="log-tools">
        <button type="button" onClick={() => open({ kind: "all" })}>Edit workout</button>
        {active.restEndsAt && done < count && <Rest end={active.restEndsAt} />}
        <button type="button" onClick={onFocusMode}>Focus mode</button>
      </div>
      {notice || (record && <p role="status">{record}</p>)}
    </div>
    <div ref={body} className="log-scroll">
      {active.exercises.map(exercise => <LiftRows key={exercise.id} exercise={exercise} definition={library.find(item => item.id === exercise.exerciseId)}
        unit={state.unit} upcoming={exercise === upcoming ? target?.id : undefined} group={supersetLabel(active, exercise.supersetGroup)} last={previous.get(exercise.exerciseId)} controller={controller} />)}
      <button type="button" className="lifeos-action button-secondary" onClick={edits.onAddExercise}><Plus size={18} />Add exercise</button>
    </div>
    {done > 0 && upcoming && target && <button type="button" className="log-next" onClick={() => {
      actions.onStop({ exerciseId: upcoming.id, setId: target.id });
      revealSet(target.id, true);
    }}>
      <span><small>Next · Set {upcoming.sets.indexOf(target) + 1} of {upcoming.sets.length}</small><strong>{upcoming.name}</strong></span>
      <b>{target.cardio ? target.cardio.durationSeconds ? cardioDurationLabel(target.cardio.durationSeconds) : "View interval" : target.reps ? target.weight ? target.weight + " " + state.unit + " × " + target.reps : target.reps + " reps" : "View set"}</b>
      <ArrowDownToLine size={18} aria-hidden="true" />
    </button>}
    {sheet?.kind === "all" && <GymWorkoutList active={active} currentId={jump ?? null} suggested={null} edits={edits}
      onPick={id => { close(); reveal(id); actions.onStop({ exerciseId: id, setId: "" }); }}
      onOptions={id => open({ kind: "edit", id, set: null })} onClose={close} />}
    {sheet?.kind === "edit" && selected && <GymExerciseOptions active={active} exerciseId={selected.id} setId={sheet.set} history={state.history} library={library} edits={edits} onClose={close} />}
    {sheet?.kind === "history" && selected && <LiftHistory exercise={selected} lift={library.find(item => item.id === selected.exerciseId)} history={state.history} unit={state.unit} onClose={close} />}
  </section>;
}
