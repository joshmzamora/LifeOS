"use client";

import { ArrowUpRight, ChevronRight, Dumbbell, ExternalLink, MapPin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ActivityQuest } from "./orca-bar";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { allGymExercises, completedSetCount, latestExercisePerformance, loadGymState, workoutDurationMinutes, type GymState } from "@/lib/gym/gym-model";
import type { UtdFacilityStatus } from "@/lib/integrations/utd/campus-status";
import { campusStatusText as statusText, dallasDate } from "@/lib/integrations/utd/campus-presentation";
import { markTrackerDoneForDate } from "@/lib/trackers/tracker-storage";
import { requestGymOpen } from "@/lib/gym/gym-open-request";

const SPLIT_META: Record<string, { day: string; focus: string }> = {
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
  const [gymState, setGymState] = useState<GymState>(loadGymState);

  useEffect(() => {
    const refresh = () => setGymState(loadGymState());
    window.addEventListener(GYM_UPDATED_EVENT, refresh);
    window.addEventListener(GYM_COMPLETED_EVENT, markGymTrackerComplete);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(GYM_UPDATED_EVENT, refresh);
      window.removeEventListener(GYM_COMPLETED_EVENT, markGymTrackerComplete);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const library = useMemo(() => allGymExercises(gymState), [gymState]);
  const recommendation = useMemo(() => recommendNextGymRoutine(gymState), [gymState]);
  const activeWorkout = gymState.activeWorkout;
  const completed = activeWorkout ? completedSetCount(activeWorkout) : 0;
  const total = activeWorkout?.exercises.reduce((count, exercise) => count + exercise.sets.length, 0) ?? 0;
  const splitIsUpperLower = ["upper-a", "lower-a", "upper-b", "lower-b"]
    .every((id) => gymState.routines.some((routine) => routine.id === id));

  const openWorkoutLog = (routineId?: string) => requestGymOpen(routineId);
  const nextRoutineId = activeWorkout?.routineId ?? recommendation?.routineId;
  // Promote the next session without renumbering the saved rotation.
  const rotation = gymState.routines.map((routine, index) => ({ routine, index }))
    .sort((a, b) => Number(b.routine.id === nextRoutineId) - Number(a.routine.id === nextRoutineId));

  return (
    <div className="rcw-panel">
      <header className="lifeos-page-header">
        <div>
          <h1 className="lifeos-page-title">Gym</h1>
          <p>{splitIsUpperLower ? "Upper / lower · 4 days" : "Your workout rotation"}</p>
        </div>
        {!activeWorkout && (
          <button type="button" className="lifeos-action rcw-log" onClick={() => openWorkoutLog()}>
            <Dumbbell size={17} aria-hidden /> Workout log
          </button>
        )}
      </header>

      {activeWorkout && (
        <section className="rcw-active-session" aria-label="Current workout">
          <div>
            <strong>{activeWorkout.name}</strong>
            <span>In progress · {completed} of {total} sets completed</span>
          </div>
          <button type="button" onClick={() => openWorkoutLog()}>Resume <ChevronRight size={16} aria-hidden /></button>
        </section>
      )}

      <ActivityQuest kind="gym" />
      <section className="rcw-plans-section">
        <div className="utd-campus-section-heading"><h2>Workouts</h2></div>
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
            const estimate = Math.min(90, Math.max(40, 20 + routine.exerciseIds.length * 7));
            return <article key={routine.id} data-next={isNext}>
              <span className="rcw-plan-number">
                {SPLIT_META[routine.id]?.day ?? `Day ${index + 1}`}
                {isNext && !activeWorkout && <strong>Up next</strong>}
              </span>
              <div className="rcw-plan-meta"><span>{routine.exerciseIds.length} exercises</span><span>{minutes ? `Last time · ${minutes} min` : `~${estimate} min`}</span></div>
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
                        : <span>{last ? `Last · ${last.weight} ${gymState.unit} × ${last.reps}` : exercise.muscle}</span>}
                    </li>;
                  })}</ol>
                </details>
              )}
              {!activeWorkout && <button type="button" aria-label={`Start ${routine.name}`} onClick={() => openWorkoutLog(routine.id)}>Start <ChevronRight size={15} aria-hidden /></button>}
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
          <strong>{loading ? "Checking hours" : rcw ? statusText(rcw) : "Hours unavailable"}</strong>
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
