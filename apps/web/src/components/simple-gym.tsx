"use client";

/**
 * Gym, simple: the next workout, what's in it, and one Start button. Tap another
 * workout to look at it, hold one to change it. The Detailed layout in
 * utd-gym-panel.tsx adds splits, estimates, XP and the facility card.
 */
import { LiftIcon, MuscleMap } from "./gym-illustrations";
import { ArrowUp, Check, ChevronRight, Dumbbell, History, Pencil, Play, Plus, RotateCcw, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { toDateInputValue } from "@/lib/dates/calendar";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";
import { MoreButton, useHoldMenu, type HoldMenu } from "@/components/hold-menu";
import { coachPlan, planFor, type CoachPlan } from "@/lib/gym/gym-coach";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { completedSetCount, formatGymDate, formatWorkoutDuration, workoutDurationMinutes, type GymExerciseDefinition, type GymRoutine, type GymState } from "@/lib/gym/gym-model";
import { playHaptic } from "@/lib/haptics";

interface SimpleGymProps {
  state: GymState;
  library: GymExerciseDefinition[];
  rotation: GymRoutine[];
  nextRoutineId?: string | null;
  /** One line such as "Open until 11 PM". */
  hours: string;
  /** Another device changed Gym too, and the two copies wait for a merge. */
  conflict?: boolean;
}

export function SimpleGym({ state, library, rotation, nextRoutineId, hours, conflict = false }: SimpleGymProps) {
  // A look at another workout ends once something is logged, so the next one shows again.
  const latestLog = state.history[0]?.id;
  const [picked, setPicked] = useState<{ id: string; after?: string } | null>(null);
  const pickedId = picked && picked.after === latestLog ? picked.id : null;
  const { bind, open, sheet } = useHoldMenu();
  const active = state.activeWorkout;
  const shown = rotation.find((routine) => routine.id === (pickedId ?? nextRoutineId)) ?? rotation[0];
  const lastDone = (routine: GymRoutine) => state.history.find((log) => log.routineId === routine.id && completedSetCount(log) > 0);

  const previous = !active && shown ? lastDone(shown) : undefined;
  const minutes = previous ? workoutDurationMinutes(previous) : 0;
  const [expanded, setExpanded] = useState<string | null>(null);
  const ids = active?.exercises.map(item => item.exerciseId) ?? shown?.exerciseIds ?? [];
  const muscles = [...new Set(ids.flatMap(id => library.find(item => item.id === id)?.muscle || []))];

  const menu = (routine: GymRoutine) => (): HoldMenu => ({
    title: routine.name,
    detail: `${routine.exerciseIds.length} exercises`,
    actions: [
      ...(active ? [] : [{ label: "Start now", icon: Play, onSelect: () => requestGymOpen(routine.id) }]),
      { label: "Edit workout", icon: Pencil, onSelect: () => requestGymOpen({ editRoutineId: routine.id }) },
      { label: "All my workouts", icon: Dumbbell, onSelect: () => requestGymOpen({ view: "routines" }) },
    ],
  });

  const drafts = state.recoveredActiveWorkouts ?? [];
  const sets = active?.exercises.flatMap((exercise) => exercise.sets) ?? [];
  const done = sets.filter(set => set.completed).length;
  const nextLift = active?.exercises.find(item => item.sets.some(set => !set.completed));
  return (
    <div className="simple-screen" data-lifeos-haptic="manual">
      <div className="simple-main">
        {active || shown ? (
          <section className="simple-card gym-preview" aria-label={active ? "Current workout" : "Next workout"} {...(active ? {} : bind(menu(shown)))}>
            <div className="gym-overview">
              <div>
                <small>{active ? "In progress" : shown.id === nextRoutineId ? "Up next" : "Workout"}</small>
                <h2>{active ? active.name : shown.name}</h2>
                {active ? <>
                  <p>{done} of {sets.length} sets done</p>
                  {nextLift && <p>{nextLift.name}</p>}
                </> : <>
                  <p>{ids.length} {ids.length === 1 ? "exercise" : "exercises"}{minutes > 0 && ` · ${formatWorkoutDuration(minutes)} last time`}</p>
                  {muscles.length > 0 && <p>{muscles.slice(0, 3).join(" · ")}{muscles.length > 3 && ` +${muscles.length - 3}`}</p>}
                </>}
              </div>
              <MuscleMap muscles={muscles} />
            </div>
            {active && sets.length > 0 && <div className="gym-meter" aria-hidden="true"><b style={{ transform: `scaleX(${done / sets.length})` }} /></div>}
            <button type="button" className="lifeos-action button-primary simple-start" aria-label={active ? "Continue" : `Start ${shown.name}`}
              onClick={() => { playHaptic("selection"); requestGymOpen(active ? undefined : shown.id); }}>
              <Play size={18} fill="currentColor" aria-hidden="true" />{active ? "Continue" : "Start workout"}
            </button>
          </section>
        ) : (
          <section className="simple-card" aria-label="Next workout">
            <h2>No workouts yet</h2>
            <p>Make one, or just start and add exercises as you go.</p>
            <button type="button" className="lifeos-action button-primary simple-start" onClick={() => requestGymOpen({ view: "routines" })}>Make a workout</button>
          </section>
        )}
        <TrainingWeek history={state.history} />
        <nav className="simple-list gym-shortcuts" aria-label="Gym screens">
          {!active && <button type="button" onClick={() => { playHaptic("selection"); requestGymOpen({ view: "routines" }); }}><Dumbbell size={19} aria-hidden="true" />Routines</button>}
          <button type="button" aria-label="Past workouts, History" onClick={() => { playHaptic("selection"); requestGymOpen({ view: "history" }); }}><History size={19} aria-hidden="true" />History</button>
          <button type="button" onClick={() => { playHaptic("selection"); requestGymOpen({ view: "progress" }); }}><TrendingUp size={19} aria-hidden="true" />Progress</button>
        </nav>
        {!active && shown && ids.length > 0 && <section className="simple-group" aria-label="Exercise preview">
          <header><h2>Exercises</h2>{previous && <span>Last done {formatGymDate(previous.endedAt)}</span>}</header>
          <ol className="simple-list lift-list">
            {ids.map((id, index) => {
              const key = `${shown.id}-${id}-${index}`;
              const target = shown.targets?.[id];
              const lift = library.find(item => item.id === id);
              const plan = coachPlan(state.history, id, state.unit, target);
              const selected = expanded === key;
              return <li key={key}>
                <button type="button" disabled={!lift} aria-expanded={selected} onClick={() => { playHaptic("selection"); setExpanded(selected ? null : key); }}>
                  <LiftIcon id={id} muscle={lift?.muscle} />
                  <span>{lift?.name ?? "Exercise"}</span>
                  {plan.sets[0].weight ? <small className="simple-plan" data-kind={plan.kind}>{plan.kind === "up" && <ArrowUp size={14} strokeWidth={3} aria-label="Heavier than last time" />}{plan.sets[0].weight} {state.unit} × {planFor(plan, 0).reps}</small>
                    : target && <small>{target.sets} × {target.minReps}{target.maxReps !== target.minReps && `–${target.maxReps}`}</small>}
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
                {selected && lift && <ExercisePreview lift={lift} plan={plan} state={state} />}
              </li>;
            })}
          </ol>
        </section>}
      </div>

      <div className="simple-side">
      {/* During a workout, the workout itself offers the merge. */}
      {conflict && !active && (
        <section className="simple-group" aria-label="Workouts to merge">
          <nav className="simple-list simple-links">
            <button type="button" onClick={() => requestGymOpen({ view: "history" })}><RotateCcw size={18} aria-hidden="true" /><span className="simple-copy"><strong>Merge your workouts</strong><small>Another device changed Gym too</small></span><ChevronRight size={17} aria-hidden="true" /></button>
          </nav>
        </section>
      )}
      {drafts.length > 0 && (
        <section className="simple-group" aria-label="Unfinished workouts">
          <header><h2>Unfinished workouts</h2></header>
          <ul className="simple-list">
            {drafts.map((draft) => {
              const logged = completedSetCount(draft);
              return (
                <li key={draft.id} className="simple-row">
                  <button type="button" className="simple-check" disabled={Boolean(active)} onClick={() => requestGymOpen({ draftId: draft.id })}>
                    <span className="simple-copy"><strong>{draft.name}</strong><small>{logged} {logged === 1 ? "set" : "sets"} logged · {active ? "Finish the current workout first" : "Resume"}</small></span>
                    {!active && <ChevronRight size={17} aria-hidden="true" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {rotation.length > 1 && !active && (
        <section className="simple-group" aria-label="Workouts">
          <header><h2>Workouts</h2></header>
          <ul className="simple-list">
            {rotation.map((routine) => {
              const last = lastDone(routine);
              const current = routine.id === shown?.id;
              return (
                <li key={routine.id} className="simple-row">
                  <button type="button" className="simple-check simple-routine" aria-pressed={current} {...bind(menu(routine))}
                    onClick={event => {
                      playHaptic("selection");
                      setExpanded(null);
                      setPicked({ id: routine.id, after: latestLog });
                      event.currentTarget.closest(".utd-hub_content")?.scrollTo({ top: 0, behavior: "instant" });
                    }}>
                    <span className="simple-copy"><strong>{routine.name}</strong><small>{last ? `Last done ${formatGymDate(last.endedAt)}` : "Not done yet"}</small></span>
                    {current && <Check size={18} aria-hidden="true" />}
                  </button>
                  <MoreButton label={routine.name} onClick={(at) => open(menu(routine)(), at)} />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!active && <div className="simple-list simple-links">
        <button type="button" onClick={() => { playHaptic("selection"); requestGymOpen({ quick: true }); }}><Plus size={18} aria-hidden="true" /><span>Empty workout</span><ChevronRight size={17} aria-hidden="true" /></button>
      </div>}


      <p className="simple-hint"><span>Rec Center West · {hours}</span>{!active && <span className="simple-hint_touch">Press and hold a workout to edit it.</span>}</p>
      </div>
      {sheet}
    </div>
  );
}

function TrainingWeek({ history }: Pick<GymState, "history">) {
  const today = useLocalDay();
  const { weekStartsOn } = usePreferences();
  const days = useMemo(() => {
    const date = new Date(today + "T12:00:00");
    date.setDate(date.getDate() - (date.getDay() - weekStartsOn + 7) % 7);
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const sessions = new Set<string>();
    for (const log of history) {
      const ended = new Date(log.endedAt);
      if (ended.getTime() >= start && completedSetCount(log)) sessions.add(toDateInputValue(ended));
    }
    return Array.from({ length: 7 }, () => {
      const key = toDateInputValue(date);
      const day = { key, name: "SMTWTFS"[date.getDay()], date: date.getDate(), trained: key <= today && sessions.has(key) };
      date.setDate(date.getDate() + 1);
      return day;
    });
  }, [today, history, weekStartsOn]);
  const total = days.filter(day => day.trained).length;
  return <button type="button" className="gym-week" onClick={() => { playHaptic("selection"); requestGymOpen({ view: "history" }); }}
    aria-label={`This week, ${total} training ${total === 1 ? "day" : "days"}. Open history`}>
    {days.map(day => <span key={day.key} data-today={day.key === today || undefined} data-trained={day.trained || undefined}>
      {day.name}<b>{day.trained ? <Check size={17} strokeWidth={3} /> : day.date}</b>
    </span>)}
  </button>;
}

function ExercisePreview({ lift, plan, state }: { lift: GymExerciseDefinition; plan: CoachPlan; state: GymState }) {
  const recent: number[] = [];
  for (const log of state.history) {
    const sets = log.exercises.find(exercise => exercise.exerciseId === lift.id)?.sets;
    const weights = sets?.filter(set => set.completed && set.type !== "warmup" && set.weight).map(set => set.weight!) ?? [];
    if (weights.length) recent.unshift(Math.max(...weights));
    if (recent.length === 6) break;
  }
  const high = Math.max(1, ...recent);
  return <div className="lift-detail">
    <div>
      <strong>{lift.muscle} · {lift.equipment}</strong>
      {lift.muscle !== "Cardio" && <p>{plan.last && `Last time · ${plan.last}. `}{plan.line}</p>}
      {recent.length > 1 && <div className="lift-trend">
        <small>Top weight · last {recent.length} sessions ({state.unit})</small>
        <div>{recent.map((value, i) => <span key={i}><b style={{ height: Math.max(3, 32 * value / high) }} />{value}</span>)}</div>
      </div>}
    </div>
    <MuscleMap muscles={[lift.muscle]} />
  </div>;
}
