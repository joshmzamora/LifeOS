"use client";

/** After a workout: what you did, what went up, and what it did for Tide. Keep the finish controls outside the scrollable review. */
import { ArrowUp, ChevronDown, Trophy } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { OrcaScene } from "@/components/orca-scene";
import { RollingNumber } from "@/components/rolling-number";
import { MuscleMap } from "./gym-illustrations";
import { cardioDurationLabel } from "@/lib/gym/gym-surface-helpers";
import { nextGymRoutineId } from "@/lib/gym/gym-intelligence";
import { recapTargets, workoutGains, type LoadSettings } from "@/lib/gym/gym-coach";
import { completedSetCount, workoutDurationMinutes, workoutVolume, workoutCardioSummary, type GymState, type GymExerciseDefinition, type GymWorkoutLog } from "@/lib/gym/gym-model";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { playHaptic } from "@/lib/haptics";
import { prefersStill } from "@/lib/pwa/motion-tokens";
import { HOOP_GOAL, orcaState } from "@/lib/suite/orca";

interface GymRecapProps {
  log: GymWorkoutLog;
  state: GymState;
  library: GymExerciseDefinition[];
  equipment?: LoadSettings;
  /** Nothing for a profile outside the suite. */
  xp: number | null;
  warning?: string | null;
  onDone(): void;
  onUndo(): void;
}

/** Numbers start at zero and roll up one after the other. */
function useCountUp(parts: number): number {
  const [shown, setShown] = useState(() => prefersStill() ? parts : 0);
  useEffect(() => {
    if (shown >= parts) return;
    const timer = window.setTimeout(() => { playHaptic("selection"); setShown(shown + 1); }, shown === 0 ? 650 : 260);
    return () => window.clearTimeout(timer);
  }, [shown, parts]);
  return shown;
}

const zeros = (text: string) => text.replace(/\d/g, "0");

export function GymRecap({ log, state, library, equipment, xp, warning, onDone, onUndo }: GymRecapProps) {
  const { history, unit } = state;
  const review = useMemo(() => {
    const muscles = new Set<string>();
    for (const lift of log.exercises) {
      const muscle = library.find(item => item.id === lift.exerciseId)?.muscle;
      if (muscle && muscle !== "Cardio" && lift.sets.some(set => set.completed && set.type !== "warmup")) muscles.add(muscle);
    }
    const nextId = nextGymRoutineId(state);
    return { muscles: [...muscles], targets: recapTargets(log, unit, equipment), cardio: workoutCardioSummary(log),
      next: state.routines.find(day => day.id === nextId)?.name };
  }, [log, library, state, unit, equipment]);
  const { snapshot, now } = useSuite();
  const tide = orcaState(snapshot, now);
  const footer = useRef<HTMLButtonElement>(null);
  // A second tap or a held Enter was still meant for the button that finished the workout.
  const settled = useRef(false);
  useEffect(() => {
    footer.current?.focus({ preventScroll: true });
    const timer = window.setTimeout(() => { settled.current = true; }, 600);
    return () => window.clearTimeout(timer);
  }, []);
  const once = (action: () => void) => () => { if (settled.current) action(); };
  const gains = useMemo(() => workoutGains(log, history), [log, history]);
  const volume = Math.round(workoutVolume(log));
  const sets = completedSetCount(log);
  const minutes = Math.max(1, workoutDurationMinutes(log));
  const stats = [
    [String(sets), sets === 1 ? "set" : "sets"],
    ...(volume ? [[volume.toLocaleString("en-US"), `${unit} lifted`]] : []),
    [String(minutes), minutes === 1 ? "minute" : "minutes"],
  ];
  const shown = useCountUp(stats.length);
  const records = gains.filter(({ record }) => record).length;
  return (
    <section className="gym-surface_shell gym-recap" aria-labelledby="gym-recap-title" data-lifeos-haptic="manual">
      <div className="recap-body">
        {warning && <p className="recap-warning" role="alert">{warning}</p>}
        <header>
          <div className="recap-ring" aria-hidden="true"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" pathLength={1} /><path d="M33 51.5 45 63 68 38" pathLength={1} /></svg></div>
          <div>
            <h2 id="gym-recap-title">{records ? records === 1 ? "New record!" : `${records} new records!` : gains.length ? "Stronger than last time." : "That’s done."}</h2>
            <p>{log.name}</p>
          </div>
        </header>
        <dl className="recap-stats">
          {stats.map(([value, label], index) => <div key={label}><dt>{label}</dt><dd><RollingNumber value={index < shown ? value : zeros(value)} /></dd></div>)}
        </dl>
        {review.muscles.length > 0 && <div className="recap-map">
          <div><strong>Muscles trained</strong><p>{review.muscles.join(" · ")}</p></div>
          <MuscleMap muscles={review.muscles} />
        </div>}
        {review.cardio.completedIntervals > 0 && <p className="recap-cardio">Cardio · {cardioDurationLabel(review.cardio.durationSeconds)}{review.cardio.distanceKm > 0 && ` · ${review.cardio.distanceKm} km`}</p>}
        {gains.length > 0 && !warning && (
          <ul className="recap-gains" aria-label="Up since last time">
            {gains.map(({ name, from, to, record }, index) => (
              <li key={index}>{record ? <Trophy size={18} aria-label="Record" /> : <ArrowUp size={18} aria-hidden="true" />}<span><strong>{name}</strong><small>Last time {from}</small></span><b>{to}</b></li>
            ))}
          </ul>
        )}
        {!warning && review.targets.length > 0 && <section className="recap-targets" aria-label="Next time">
          <h3>Next time</h3>
          {review.targets.map(({ id, name, rows, index, reason, partial }) => <details key={id}>
            <summary>
              <span><strong>{name}</strong><small>Set {rows[index].position} · Today {rows[index].today}</small></span>
              <b>{rows[index].next}</b><ChevronDown size={16} aria-hidden="true" />
            </summary>
            <p>{reason}{partial && " Only logged working sets are shown."}</p>
            {rows.length > 1 && <ol>{rows.map((row, i) => <li key={i}>Set {row.position}<span>{row.today} → {row.next}</span></li>)}</ol>}
          </details>)}
        </section>}
        {!warning && review.next && <p className="recap-upcoming">Next workout <strong>{review.next}</strong></p>}
        {xp !== null && (
          <div className="recap-tide">
            <OrcaScene act={tide.tricks.filter(({ learned }) => learned).at(-1)?.id ?? "hoop"} scale={tide.stage.scale} />
            <p><strong>+{xp} XP for {tide.name}</strong><small>{tide.hoops >= HOOP_GOAL ? "Workout goal met this week" : `${tide.hoops} of ${HOOP_GOAL} workouts this week`}</small></p>
          </div>
        )}
      </div>
      <footer className="focus-foot">
        <button type="button" className="focus-log" ref={footer} onKeyDown={(event) => { if (event.repeat) event.preventDefault(); }} onClick={once(onDone)}>Done</button>
        <button type="button" className="focus-finish" onClick={once(onUndo)}>Undo finish</button>
      </footer>
    </section>
  );
}
