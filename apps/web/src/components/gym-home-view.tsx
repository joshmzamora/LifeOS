"use client";

import { ChevronRight, Dumbbell, Plus, RotateCcw } from "lucide-react";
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
  onStartQuickWorkout(): void;
  onStartRoutine(routine: GymRoutine): void;
  onRepeatWorkout(workout: GymWorkoutLog): void;
}

export function GymHomeView({
  state,
  records,
  recentSeven,
  onViewChange,
  onStartQuickWorkout,
  onStartRoutine,
  onRepeatWorkout,
}: GymHomeViewProps) {
  const nextRoutine = recommendNextGymRoutine(state);
  return (
    <div className={styles.screen}>
      <button type="button" className={styles.quickWorkout} onClick={onStartQuickWorkout}>
        <span className={styles.bigIcon}><Plus size={22} aria-hidden="true" /></span>
        <span><strong>Quick workout</strong><small>Start empty</small></span>
        <ChevronRight size={18} aria-hidden="true" />
      </button>

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}><strong>Routines</strong><button type="button" onClick={() => onViewChange("routines")}>Edit</button></div>
        <div className={styles.nativeList}>
          {state.routines.map((routine) => {
            const isNext = nextRoutine?.routineId === routine.id;
            return (
              <button type="button" className={styles.nativeRow} key={routine.id} data-next={isNext} aria-label={`Start ${routine.name} workout`} onClick={() => onStartRoutine(routine)}>
                <span className={styles.rowIcon}><Dumbbell size={18} aria-hidden="true" /></span>
                <span className={styles.rowCopy}>
                  <strong>{routine.name}{isNext && <em className="gym-routine-next">Next</em>}</strong>
                  <small>{isNext && nextRoutine ? `${routine.exerciseIds.length} exercises · ~${nextRoutine.estimatedMinutes} min` : `${routine.exerciseIds.length} exercises · ${routine.restSeconds}s rest`}</small>
                </span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>

      {state.history[0] && (
        <section className={styles.nativeSection}>
          <div className={styles.sectionTitle}><strong>Last workout</strong><button type="button" onClick={() => onViewChange("history")}>History</button></div>
          <button type="button" className={styles.lastWorkout} onClick={() => onRepeatWorkout(state.history[0])}>
            <span><strong>{state.history[0].name}</strong><small>{formatGymDate(state.history[0].endedAt)} · {completedSetCount(state.history[0])} sets · {formatWorkoutDuration(workoutDurationMinutes(state.history[0]))}</small></span>
            <span>Repeat <RotateCcw size={14} aria-hidden="true" /></span>
          </button>
        </section>
      )}

      <div className={styles.miniStats}>
        <div><strong>{recentSeven.length}</strong><span>This week</span></div>
        <div><strong>{state.history.length}</strong><span>Workouts</span></div>
        <div><strong>{records.length}</strong><span>PR lifts</span></div>
      </div>
    </div>
  );
}
