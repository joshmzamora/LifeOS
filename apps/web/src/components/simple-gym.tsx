"use client";

/**
 * Gym, simple: the next workout, what's in it, and one Start button. Tap another
 * workout to look at it, hold one to change it. The Detailed layout in
 * utd-gym-panel.tsx adds splits, estimates, XP and the facility card.
 */
import { prefersStill } from "@/lib/pwa/motion-tokens";
import { ArrowUp, Check, ChevronRight, Dumbbell, History, Pencil, Play, Plus, RotateCcw, TrendingUp } from "lucide-react";
import { useState } from "react";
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

const heaviest = (plan: CoachPlan) => Math.max(...plan.sets.map(({ weight }) => weight ?? 0));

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
  const muscles = [...new Set(shown?.exerciseIds.map(id => library.find(item => item.id === id)?.muscle).filter(Boolean))];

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
  return (
    <div className="simple-screen" data-lifeos-haptic="manual">
      <div className="simple-main">
      {active ? (
        <section className="simple-card" aria-label="Current workout">
          <small>In progress</small>
          <h2>{active.name}</h2>
          <p>{sets.filter((set) => set.completed).length} of {sets.length} sets done</p>
          <button type="button" className="lifeos-action button-primary simple-start" onClick={() => requestGymOpen()}>Continue</button>
        </section>
      ) : shown ? (
        <section className="simple-card" aria-label="Next workout" {...bind(menu(shown))}>
          <small>{shown.id === nextRoutineId ? "Up next" : "Workout"}</small>
          <h2>{shown.name}</h2>
          {muscles.length > 0 && <p>{muscles.slice(0, 3).join(" · ")}{muscles.length > 3 && ` +${muscles.length - 3}`}</p>}
          {previous && <p>Last done {formatGymDate(previous.endedAt)}{minutes > 0 && ` · ${formatWorkoutDuration(minutes)}`}</p>}
          <ol>
            {shown.exerciseIds.map((id, index) => {
              const target = shown.targets?.[id];
              const plan = coachPlan(state.history, id, state.unit, target);
              return (
                <li key={`${id}-${index}`}>
                  <span>{library.find((exercise) => exercise.id === id)?.name ?? "Exercise"}</span>
                  {plan.sets[0].weight ? <small className="simple-plan" data-kind={plan.kind}>{plan.kind === "up" && <ArrowUp size={14} strokeWidth={3} aria-label="Heavier than last time" />}{heaviest(plan)} {state.unit} × {planFor(plan, plan.sets.length - 1).reps}</small>
                    : target && <small>{target.sets} × {target.minReps}{target.maxReps !== target.minReps && `–${target.maxReps}`}</small>}
                </li>
              );
            })}
          </ol>
          <button type="button" className="lifeos-action button-primary simple-start" aria-label={`Start ${shown.name}`} onClick={() => requestGymOpen(shown.id)}>Start</button>
        </section>
      ) : (
        <section className="simple-card" aria-label="Next workout">
          <h2>No workouts yet</h2>
          <p>Make one, or just start and add exercises as you go.</p>
          <button type="button" className="lifeos-action button-primary simple-start" onClick={() => requestGymOpen({ view: "routines" })}>Make a workout</button>
        </section>
      )}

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
                    onClick={() => {
                      playHaptic("selection");
                      setPicked({ id: routine.id, after: latestLog });
                      document.querySelector(".utd-hub_content")?.scrollTo({ top: 0, behavior: prefersStill() ? "auto" : "smooth" });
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

      <nav className="simple-list simple-links" aria-label="Gym screens">
        {!active && <button type="button" onClick={() => requestGymOpen({ quick: true })}><Plus size={18} aria-hidden="true" /><span>Empty workout</span><ChevronRight size={17} aria-hidden="true" /></button>}
        <button type="button" onClick={() => requestGymOpen({ view: "history" })}><History size={18} aria-hidden="true" /><span>Past workouts</span><ChevronRight size={17} aria-hidden="true" /></button>
        <button type="button" onClick={() => requestGymOpen({ view: "progress" })}><TrendingUp size={18} aria-hidden="true" /><span>Progress</span><ChevronRight size={17} aria-hidden="true" /></button>
      </nav>

      <p className="simple-hint"><span>Rec Center West · {hours}</span><span className="simple-hint_touch">Press and hold a workout to edit it.</span></p>
      </div>
      {sheet}
    </div>
  );
}
