"use client";

import { pressFor } from "@/lib/navigation/view-preload";
import { ArrowUpRight, ChevronRight, Dumbbell, ExternalLink, MapPin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { buildPlan } from "@/lib/gym/gym-plan";
import { GymSetup } from "./gym-setup";
import { GymSplitPicker } from "./gym-split-picker";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import { ActivityQuest } from "./orca-bar";
import { SimpleGym } from "./simple-gym";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";
import { nextGymRoutineId } from "@/lib/gym/gym-intelligence";
import { allGymExercises, completedSetCount, currentGymSplit, formatWorkoutDuration, gymAfter, gymStateInUnit, gymRotation, latestExercisePerformance, loadGymState, readGymScreen, saveGymState, selectGymSplit, workoutDurationMinutes, type GymSplit, type GymState } from "@/lib/gym/gym-model";
import type { UtdFacilityStatus } from "@/lib/integrations/utd/campus-status";
import { campusStatusText as statusText, dallasDate } from "@/lib/integrations/utd/campus-presentation";
import { markTrackerDoneForDate } from "@/lib/trackers/tracker-storage";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { gymPendingSync } from "@/lib/storage/personal-state-client";

const SPLIT_META: Record<string, { day: string; focus: string }> = {
  "joel-push": { day: "Day 1", focus: "Chest · shoulders · triceps" },
  "joel-pull": { day: "Day 2", focus: "Back · traps · biceps" },
  "joel-legs-abs": { day: "Day 3", focus: "Legs · calves · abs" },
  "upper-a": { day: "Day 1", focus: "Chest · back · shoulders" },
  "lower-a": { day: "Day 2", focus: "Squat · hamstrings · core" },
  "upper-b": { day: "Day 3", focus: "Back · chest · arms" },
  "lower-b": { day: "Day 4", focus: "Hinge · quads · glutes" },
};

const UREC_URL = "https://urec.utdallas.edu/";
const RCW_FACILITIES_URL = "https://urec.utdallas.edu/urec-facilities/";
const GYM_UPDATED_EVENT = "lifeos:gym-updated";
const GYM_COMPLETED_EVENT = "lifeos:gym-workout-completed";

function markGymTrackerComplete(): void {
  try {
    markTrackerDoneForDate("gym", dallasDate());
    window.dispatchEvent(new Event("lifeos:tracker-updated"));
  } catch {
    // Completing a session should still work if browser storage is temporarily unavailable.
  }
}

export function RcwGymPanel({ rcw, loading }: { rcw?: UtdFacilityStatus; loading: boolean }) {
  const [gymState, setGymState] = useState<GymState>(readGymScreen);
  const [setup, setSetup] = useState(false);
  const [splitError, setSplitError] = useState(false);
  const [conflict, setConflict] = useState(false);
  const { gymLayout } = usePreferences();

  function chooseSplit(split: GymSplit) {
    const current = loadGymState();
    const next = selectGymSplit(current, split);
    const saved = current === next || saveGymState(next);
    setSplitError(!saved);
    if (saved) {
      setGymState(next);
      window.dispatchEvent(new Event(GYM_UPDATED_EVENT));
    }
  }

  useEffect(() => {
    const checkConflict = () => void gymPendingSync().then(setConflict, () => undefined);
    const refresh = (event?: Event) => setGymState(gymAfter(event));
    checkConflict();
    const onApplied = (event: Event) => {
      if ((event as CustomEvent).detail?.namespace !== "gym") return;
      refresh();
      checkConflict();
    };
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
    window.addEventListener(GYM_UPDATED_EVENT, refresh);
    window.addEventListener(GYM_COMPLETED_EVENT, markGymTrackerComplete);
    window.addEventListener("focus", refresh);
    window.addEventListener("lifeos:gym-sync-conflict", checkConflict);
    return () => {
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onApplied);
      window.removeEventListener(GYM_UPDATED_EVENT, refresh);
      window.removeEventListener(GYM_COMPLETED_EVENT, markGymTrackerComplete);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("lifeos:gym-sync-conflict", checkConflict);
    };
  }, []);

  const { activeWorkout, customExercises } = gymState;
  const library = useMemo(() => allGymExercises({ customExercises }), [customExercises]);
  const nextRoutineId = useMemo(() => activeWorkout ? activeWorkout.routineId : nextGymRoutineId(gymState), [activeWorkout, gymState]);
  const openWorkoutLog = (routineId?: string) => requestGymOpen(routineId);
  const routines = gymRotation(gymState);

  const hours = loading ? "Checking hours" : rcw ? statusText(rcw) : "Hours unavailable";

  if (gymLayout === "simple") {
    const canPlan = !activeWorkout && !conflict;
    const firstVisit = !gymState.history.length && !gymState.split && !gymState.recoveredActiveWorkouts?.length;
    return (
      <div className="rcw-panel">
        <header className="lifeos-page-header"><h1 className="lifeos-page-title">Gym</h1>
          {canPlan && !firstVisit && <button className="lifeos-action button-secondary" type="button" onClick={() => setSetup(true)}>
            My plan
          </button>}
        </header>
        {canPlan && firstVisit && <button className="gym-welcome" type="button" aria-label="Set up Gym" onClick={() => setSetup(true)}>
          <Dumbbell size={22} aria-hidden="true" />
          <span><strong>Set up Gym</strong><small>Choose your goal, days and equipment</small></span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>}
        {setup && canPlan && <GymSetup state={gymState} library={library} close={() => setSetup(false)}
          save={(split, unit, personal) => {
            const current = loadGymState();
            if (current.activeWorkout) return false;
            const plan = personal ? buildPlan(current, personal) : { ...selectGymSplit(current, split), split };
            const next = unit === current.unit ? plan : gymStateInUnit(plan, unit);
            if (!saveGymState(next)) return false;
            setGymState(next);
            window.dispatchEvent(new Event(GYM_UPDATED_EVENT));
            return true;
          }} />}
        <SimpleGym state={gymState} library={library} rotation={routines} nextRoutineId={nextRoutineId} hours={hours} conflict={conflict} />
      </div>
    );
  }

  const completed = activeWorkout ? completedSetCount(activeWorkout) : 0;
  const total = activeWorkout?.exercises.reduce((count, exercise) => count + exercise.sets.length, 0) ?? 0;
  const split = currentGymSplit(gymState);
  // Promote the next session without renumbering the saved rotation.
  const rotation = routines.map((routine, index) => ({ routine, index }))
    .sort((a, b) => Number(b.routine.id === nextRoutineId) - Number(a.routine.id === nextRoutineId));

  return (
    <div className="rcw-panel">
      <header className="lifeos-page-header">
        <h1 className="lifeos-page-title">Gym</h1>
        {!activeWorkout && (
          <button type="button" {...pressFor.gymLog} className="lifeos-action rcw-log" onClick={() => openWorkoutLog()}>
            <Dumbbell size={17} aria-hidden /> Workout log
          </button>
        )}
      </header>

      {activeWorkout && (
        <section className="rcw-active-session" aria-label="Current workout">
          <div>
            <strong>{activeWorkout.name}</strong>
            <span>{completed} of {total} sets done</span>
          </div>
          <button type="button" {...pressFor.gymLog} onClick={() => openWorkoutLog()}>Resume <ChevronRight size={16} aria-hidden /></button>
        </section>
      )}

      <ActivityQuest kind="gym" />
      <section className="rcw-plans-section">
        <GymSplitPicker value={split} onChange={chooseSplit} />
        {splitError && <p role="alert">Couldn’t save your split. Check device storage and try again.</p>}
        {!rotation.length && <p>Choose a split above or create a routine in the workout log.</p>}
        <div className="rcw-plan-grid" aria-label="Workout rotation">
          {rotation.map(({ routine, index }) => {
            const exercises = routine.exerciseIds
              .map((id) => library.find((exercise) => exercise.id === id))
              .filter(exercise => exercise !== undefined);
            const focus = SPLIT_META[routine.id]?.focus
              ?? [...new Set(exercises.map((exercise) => exercise?.muscle).filter(Boolean))].slice(0, 3).join(" · ")
              ?? "Full workout";
            const isNext = routine.id === nextRoutineId;
            const previous = gymState.history.find(log => log.routineId === routine.id && completedSetCount(log) > 0);
            const minutes = previous && workoutDurationMinutes(previous);
            const sets = exercises.reduce((count, exercise) => count + (routine.targets?.[exercise.id]?.sets ?? 0), 0);
            const estimate = Math.min(90, Math.max(40, 20 + routine.exerciseIds.length * 7));
            return <article key={routine.id} data-next={isNext}>
              <span className="rcw-plan-number">
                {SPLIT_META[routine.id]?.day ?? `Day ${index + 1}`}
                {isNext && !activeWorkout && <strong>Up next</strong>}
              </span>
              <p className="rcw-plan-meta">{[`${routine.exerciseIds.length} exercises`, sets > 0 && exercises.every(exercise => routine.targets?.[exercise.id]) && `${sets} sets`, minutes ? `Last\u00a0time\u00a0${formatWorkoutDuration(minutes)}` : `About ${estimate} min`].filter(Boolean).join(" · ")}</p>
              <h3>{routine.name}</h3>
              <p>{focus}</p>
              {exercises.length > 0 && (
                <details className="rcw-exercises">
                  <summary>View exercises <ChevronRight size={14} aria-hidden /></summary>
                  <ol>{exercises.map((exercise, position) => {
                    const target = routine.targets?.[exercise.id];
                    const last = latestExercisePerformance(gymState.history, exercise.id)?.sets.find(set => set.completed && set.reps && set.weight && (!set.type || set.type === "working"));
                    return <li key={position}>{exercise.name}
                      {target ? <span>{target.sets} × {target.minReps}{target.maxReps !== target.minReps && `–${target.maxReps}`}</span>
                        : <span>{last ? `${last.weight} ${gymState.unit} × ${last.reps}` : exercise.muscle}</span>}
                    </li>;
                  })}</ol>
                </details>
              )}
              {!activeWorkout && <button type="button" aria-label={`Start ${routine.name}`} {...pressFor.gymLog} onClick={() => openWorkoutLog(routine.id)}>Start <ChevronRight size={15} aria-hidden /></button>}
            </article>;
          })}
        </div>
      </section>
      <section className="rcw-summary" aria-label="Rec Center West information">
        <div className="rcw-summary-copy">
          <strong>Rec Center West</strong>
          <span><MapPin size={13} aria-hidden /> Next to Andromeda Hall and Dining Hall West</span>
        </div>
        <div className="rcw-summary-hours" data-open={rcw?.open === true}>
          <strong>{hours}</strong>
          {rcw?.hoursToday && <span>{rcw.hoursToday}</span>}
        </div>
        <div className="rcw-summary-actions" data-workout-active={activeWorkout ? "true" : undefined}>
          <a href={RCW_FACILITIES_URL} target="_blank" rel="noreferrer">Facility details <ArrowUpRight size={14} aria-hidden /></a>
          <a href={UREC_URL} target="_blank" rel="noreferrer">Official hours <ExternalLink size={13} aria-hidden /></a>
        </div>
      </section>
    </div>
  );
}
