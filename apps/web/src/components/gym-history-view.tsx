"use client";

import { ChevronDown, History, RotateCcw, Trash2 } from "lucide-react";
import {
  completedSetCount,
  formatGymDate,
  formatWorkoutDuration,
  workoutDurationMinutes,
  workoutVolume,
  type GymState,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import { setType } from "@/lib/gym/gym-surface-helpers";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

interface GymHistoryViewProps {
  state: GymState;
  expandedHistoryId: string | null;
  onExpandedHistoryId(id: string | null): void;
  onRepeatWorkout(workout: GymWorkoutLog): void;
  onDeleteHistory(id: string): void;
  finishedWorkoutId: string | null;
  onUndoFinish(): void;
}

export function GymHistoryView({
  state,
  expandedHistoryId,
  onExpandedHistoryId,
  onRepeatWorkout,
  onDeleteHistory,
  finishedWorkoutId,
  onUndoFinish,
}: GymHistoryViewProps) {
  if (state.history.length === 0) {
    return <div className={styles.screen}><div className={styles.emptyState}><History size={25} aria-hidden="true" /><strong>No workouts yet</strong></div></div>;
  }

  return (
    <div className={styles.screen}>
      {state.history.some((workout) => workout.id === finishedWorkoutId) && (
        <div className="gym-undo-finish" role="status"><span>Workout saved</span><button type="button" onClick={onUndoFinish}>Undo finish</button></div>
      )}
      <div className={styles.historyList}>
        {state.history.map((workout) => {
          const expanded = expandedHistoryId === workout.id;
          return (
            <article className={styles.historyCard} key={workout.id}>
              <button type="button" className={styles.historySummary} onClick={() => onExpandedHistoryId(expanded ? null : workout.id)}>
                <span><small>{formatGymDate(workout.endedAt)}</small><strong>{workout.name}</strong><em>{completedSetCount(workout)} sets · {formatWorkoutDuration(workoutDurationMinutes(workout))} · {Math.round(workoutVolume(workout)).toLocaleString()} {state.unit}</em></span>
                <ChevronDown size={18} data-open={expanded} aria-hidden="true" />
              </button>
              {expanded && (
                <div className={styles.historyDetails}>
                  {workout.exercises.map((exercise) => (
                    <div key={exercise.id}><strong>{exercise.name}</strong><span>{exercise.sets.filter((set) => set.completed).map((set) => set.cardio?.durationSeconds
                      ? `${Math.round(set.cardio.durationSeconds / 60)} min${set.cardio.distanceKm ? ` · ${set.cardio.distanceKm} km` : ""}`
                      : `${setType(set) === "warmup" ? "W " : ""}${set.weight ?? 0} × ${set.reps ?? 0}`).join(" · ") || "—"}</span></div>
                  ))}
                  <div className={styles.historyActions}>
                    <button type="button" onClick={() => onRepeatWorkout(workout)}><RotateCcw size={15} aria-hidden="true" />Repeat</button>
                    <button type="button" onClick={() => onDeleteHistory(workout.id)}><Trash2 size={15} aria-hidden="true" />Delete</button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
