"use client";

import { ArrowUpRight, ChevronRight, Copy, Dumbbell, Pencil, Plus, RotateCcw } from "lucide-react";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import {
  completedSetCount,
  formatGymDate,
  formatWorkoutDuration,
  workoutDurationMinutes,
  type ExerciseRecord,
  type GymRoutine,
  type GymState,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import type { GymView } from "@/components/gym-dashboard-views";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

interface GymHomeViewProps {
  state: GymState;
  records: ExerciseRecord[];
  recentSeven: GymWorkoutLog[];
  onViewChange(view: GymView): void;
  onEditRoutine(id: string): void;
  onOpenJoelProgram(): void;
  onStartQuickWorkout(): void;
  onStartRoutine(routine: GymRoutine): void;
  onResumeRecoveredWorkout(workoutId: string): void;
  onRepeatWorkout(workout: GymWorkoutLog): void;
}

export function GymHomeView({
  state,
  records,
  recentSeven,
  onViewChange,
  onEditRoutine,
  onOpenJoelProgram,
  onStartQuickWorkout,
  onStartRoutine,
  onResumeRecoveredWorkout,
  onRepeatWorkout,
}: GymHomeViewProps) {
  const nextRoutine = recommendNextGymRoutine(state);
  const suggested = state.routines.find((routine) => routine.id === nextRoutine?.routineId);
  const last = state.history[0];

  return (
    <div className={`${styles.screen} gym-home`}>
      <section className="gym-home-hero" aria-label="Start a workout">
        <span className="gym-home-kicker">{suggested ? "UP NEXT" : "YOUR TRAINING"}</span>
        <h2>{suggested ? suggested.name : "Start a workout"}</h2>
        <p>{suggested ? `${suggested.exerciseIds.length} exercises · Pick up where you left off` : "Choose a routine or build your own session."}</p>
        <div className="gym-home-actions">
          {suggested ? (
            <button type="button" className="gym-home-primary" onClick={() => onStartRoutine(suggested)}>
              <Dumbbell size={18} aria-hidden="true" /> Start workout <ArrowUpRight size={17} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="gym-home-primary" onClick={onStartQuickWorkout}>
              <Plus size={18} aria-hidden="true" /> Start workout <ArrowUpRight size={17} aria-hidden="true" />
            </button>
          )}
          {suggested && <button type="button" className="gym-home-secondary" onClick={onStartQuickWorkout}><Plus size={17} aria-hidden="true" /> Start empty</button>}
        </div>
      </section>

      <div className="gym-home-overview" aria-label="Training summary">
        <span><strong>{recentSeven.length}</strong> Last 7 days</span>
        <span><strong>{state.history.length}</strong> Total sessions</span>
        <span><strong>{records.length}</strong> Best lifts</span>
      </div>

      {Boolean(state.recoveredActiveWorkouts?.length) && (
        <section className={styles.nativeSection} aria-label="Unfinished workout recovery">
          <div className={styles.sectionTitle}><strong>Recover unfinished workouts</strong></div>
          <div className="gym-home-routines">
            {state.recoveredActiveWorkouts?.map((draft) => (
              <button type="button" key={draft.id}
                className={`${styles.nativeRow} gym-home-routine`}
                onClick={() => onResumeRecoveredWorkout(draft.id)}>
                <span className={styles.rowIcon}><RotateCcw size={18} aria-hidden="true" /></span>
                <span className={styles.rowCopy}>
                  <strong>{draft.name}</strong>
                  <small>{draft.exercises.length} exercises · Unfinished recovery copy</small>
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}>
          <strong>Your routines</strong>
          <button type="button" onClick={() => onViewChange("routines")}>Manage <ChevronRight size={15} aria-hidden="true" /></button>
        </div>
        <div className="gym-home-routines">
          {state.routines.length === 0 && <p className="gym-home-empty">No routines yet. Create one in Routines, or start an empty workout.</p>}
          {state.routines.map((routine) => {
            const isNext = nextRoutine?.routineId === routine.id;
            return (
              <div className="gym-home-routine-line" key={routine.id}>
                <button type="button" className={`${styles.nativeRow} gym-home-routine`} data-next={isNext}
                  aria-label={`Start ${routine.name} workout`} onClick={() => onStartRoutine(routine)}>
                  <span className={styles.rowIcon}><Dumbbell size={18} aria-hidden="true" /></span>
                  <span className={styles.rowCopy}>
                    <strong>{routine.name}{isNext && <em className="gym-routine-next">Up next</em>}</strong>
                    <small>{routine.exerciseIds.length} exercises</small>
                  </span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
                <button type="button" className="gym-home-edit-routine" aria-label={`Edit ${routine.name} workout`}
                  onClick={() => onEditRoutine(routine.id)}><Pencil size={17} aria-hidden="true" /></button>
              </div>
            );
          })}
          <button type="button" className="gym-home-program-link" onClick={onOpenJoelProgram}>
            <Copy size={18} aria-hidden="true" /><span>View Joel&apos;s program<small>Push, Pull and Legs/Abs · copy and customize</small></span><ChevronRight size={17} aria-hidden="true" />
          </button>
        </div>
      </section>

      {last && (
        <section className={styles.nativeSection}>
          <div className={styles.sectionTitle}><strong>Recent activity</strong><button type="button" onClick={() => onViewChange("history")}>History <ChevronRight size={15} aria-hidden="true" /></button></div>
          <button type="button" className={`${styles.lastWorkout} gym-home-recent`} onClick={() => onRepeatWorkout(last)} aria-label={`Repeat ${last.name}`}>
            <span><strong>{last.name}</strong><small>{formatGymDate(last.endedAt)} · {completedSetCount(last)} sets · {formatWorkoutDuration(workoutDurationMinutes(last))}</small></span>
            <span>Repeat <RotateCcw size={15} aria-hidden="true" /></span>
          </button>
        </section>
      )}
    </div>
  );
}
