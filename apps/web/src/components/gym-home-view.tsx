"use client";

import { ArrowUpRight, ChevronRight, Copy, Dumbbell, Pencil, Plus, RotateCcw, Zap } from "lucide-react";
import { GymSplitPicker } from "./gym-split-picker";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { REC_CENTER_WEST_FACILITY, REC_CENTER_WEST_PROGRAM } from "@/lib/gym/rec-center-west-program";
import {
  currentGymSplit,
  gymRotation,
  type GymSplit,
  completedSetCount,
  formatGymDate,
  formatWorkoutDuration,
  workoutDurationMinutes,
  type GymRoutine,
  type GymState,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";

interface GymHomeViewProps {
  state: GymState;
  onChooseSplit(split: GymSplit): void;
  recentSeven: GymWorkoutLog[];
  onEditRoutine(id: string): void;
  onOpenJoelProgram(): void;
  onCopyWestProgram(routineId?: string): void;
  onStartQuickWorkout(): void;
  onStartRoutine(routine: GymRoutine): void;
  onResumeRecoveredWorkout(workoutId: string): void;
  onRepeatWorkout(workout: GymWorkoutLog): void;
}

export function GymHomeView({
  state,
  onChooseSplit,
  recentSeven,
  onEditRoutine,
  onOpenJoelProgram,
  onCopyWestProgram,
  onStartQuickWorkout,
  onStartRoutine,
  onResumeRecoveredWorkout,
  onRepeatWorkout,
}: GymHomeViewProps) {
  const simple = usePreferences().gymLayout === "simple";
  const rotation = gymRotation(state);
  const nextRoutine = recommendNextGymRoutine(state);
  const suggested = state.routines.find((routine) => routine.id === nextRoutine?.routineId);
  const last = state.history[0];
  const trainedDates = new Set(recentSeven.map((workout) => new Date(workout.endedAt).toDateString()));
  const lastWeek = Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setHours(12, 0, 0, 0);
    day.setDate(day.getDate() - (6 - index));
    return {
      key: day.toDateString(),
      label: day.toLocaleDateString(undefined, { weekday: "narrow" }),
      description: day.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" }),
      trained: trainedDates.has(day.toDateString()),
      today: index === 6,
    };
  });
  const trainingDays = lastWeek.filter((day) => day.trained).length;

  return (
    <div className={`${styles.screen} gym-home`}>
      {!simple && <GymSplitPicker value={currentGymSplit(state)} onChange={onChooseSplit} />}
      <section className="gym-home-hero" aria-label="Start a workout">
        <div className="gym-home-hero-top">
          <span className="gym-home-kicker">{suggested ? "Today's workout" : "Training"}</span>
          <span className="gym-home-hero-symbol" aria-hidden="true"><Zap size={19} /></span>
        </div>
        <h2>{suggested ? suggested.name : "Ready to move?"}</h2>
        <p>{suggested ? `${suggested.exerciseIds.length} exercises ready to go` : "Pick a routine or create your own."}</p>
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
          {suggested && <button type="button" className="gym-home-secondary" aria-label="Start empty workout" onClick={onStartQuickWorkout}><Plus size={17} aria-hidden="true" /> Empty</button>}
        </div>
      </section>

      {!simple && <><div className="gym-home-overview" aria-label="Training rhythm over the last 7 days">
        <div className="gym-home-week-copy">
          <span>Last 7 days</span>
          <strong>{trainingDays}<small> of 7 active</small></strong>
        </div>
        <div className="gym-home-week-track" role="img" aria-label={`${trainingDays} of the last 7 days had a workout`}>
          {lastWeek.map((day) => (
            <span key={day.key} data-trained={day.trained} data-today={day.today} aria-hidden="true" title={`${day.description}: ${day.trained ? "Trained" : "Rest"}`}>
              <i /><small>{day.label}</small>
            </span>
          ))}
        </div>
      </div>

      <section className="gym-rcw-card" aria-label={`${REC_CENTER_WEST_FACILITY.name} routines`}>
        <div className="gym-rcw-head">
          <div>
            <h3>{REC_CENTER_WEST_FACILITY.name}</h3>
            <p>{REC_CENTER_WEST_FACILITY.subtitle} · these workouts earn suite XP</p>
          </div>
        </div>
        <ul className="gym-rcw-chips" aria-label="Rec Center West features">
          {REC_CENTER_WEST_FACILITY.features.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        <div className="gym-rcw-routines">
          {REC_CENTER_WEST_PROGRAM.map((routine) => (
            <div className="gym-rcw-routine" key={routine.id}>
              <span>
                <strong>{routine.name}</strong>
                <small>{routine.exerciseIds.length} exercises</small>
              </span>
              <button type="button" className="gym-rcw-copy" aria-label={`Copy ${routine.name} to my workouts`}
                onClick={() => onCopyWestProgram(routine.id)}>
                <Copy size={15} aria-hidden="true" /> Copy
              </button>
            </div>
          ))}
        </div>
      </section></>}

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
                  <small>{completedSetCount(draft)} {completedSetCount(draft) === 1 ? "set" : "sets"} logged · Unfinished recovery copy</small>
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
        </div>
        <div className="gym-home-routines">
          {state.routines.length === 0 && <p className="gym-home-empty">No routines yet. Create one in Routines, or start an empty workout.</p>}
          {rotation.map((routine) => {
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
          {!simple && <button type="button" className="gym-home-program-link" onClick={onOpenJoelProgram}>
            <Copy size={18} aria-hidden="true" /><span>View Joel&apos;s program<small>Push, Pull and Legs/Abs · copy and customize</small></span><ChevronRight size={17} aria-hidden="true" />
          </button>}
        </div>
      </section>

      {last && (
        <section className={`${styles.nativeSection} gym-home-last-session`}>
          <div className={styles.sectionTitle}><strong>Recent activity</strong></div>
          <button type="button" className={`${styles.lastWorkout} gym-home-recent`} onClick={() => onRepeatWorkout(last)} aria-label={`Repeat ${last.name}`}>
            <span><strong>{last.name}</strong><small>{formatGymDate(last.endedAt)} · {completedSetCount(last)} sets · {formatWorkoutDuration(workoutDurationMinutes(last))}</small></span>
            <span>Repeat <RotateCcw size={15} aria-hidden="true" /></span>
          </button>
        </section>
      )}
    </div>
  );
}
