"use client";

/** After a workout: what you did, what went up, and what it did for Tide. One screen, one button. */
import { ArrowUp, Trophy } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { OrcaScene } from "@/components/orca-scene";
import { RollingNumber } from "@/components/rolling-number";
import { workoutGains } from "@/lib/gym/gym-coach";
import { completedSetCount, workoutDurationMinutes, workoutVolume, type GymUnit, type GymWorkoutLog } from "@/lib/gym/gym-model";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { playHaptic } from "@/lib/haptics";
import { prefersStill } from "@/lib/pwa/motion-tokens";
import { HOOP_GOAL, orcaState } from "@/lib/suite/orca";

interface GymRecapProps {
  log: GymWorkoutLog;
  history: GymWorkoutLog[];
  unit: GymUnit;
  /** Nothing for a profile outside the suite. */
  xp: number | null;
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

export function GymRecap({ log, history, unit, xp, onDone, onUndo }: GymRecapProps) {
  const { snapshot, now } = useSuite();
  const tide = orcaState(snapshot, now);
  const footer = useRef<HTMLButtonElement>(null);
  useEffect(() => footer.current?.focus({ preventScroll: true }), []);
  const gains = useMemo(() => workoutGains(log, history), [log, history]);
  const volume = Math.round(workoutVolume(log));
  const stats = [
    [String(completedSetCount(log)), "sets"],
    ...(volume ? [[volume.toLocaleString("en-US"), `${unit} lifted`]] : []),
    [String(Math.max(1, workoutDurationMinutes(log))), "minutes"],
  ];
  const shown = useCountUp(stats.length);
  const records = gains.filter(({ record }) => record).length;
  return (
    <section className="gym-surface_shell gym-recap" aria-labelledby="gym-recap-title" data-lifeos-haptic="manual">
      <div className="recap-ring" aria-hidden="true"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" pathLength={1} /><path d="M33 51.5 45 63 68 38" pathLength={1} /></svg></div>
      <header>
        <h2 id="gym-recap-title">{records ? records === 1 ? "New record!" : `${records} new records!` : gains.length ? "Stronger than last time." : "That’s done."}</h2>
        <p>{log.name}</p>
      </header>
      <dl className="recap-stats">
        {stats.map(([value, label], index) => <div key={label}><dt>{label}</dt><dd><RollingNumber value={index < shown ? value : zeros(value)} /></dd></div>)}
      </dl>
      {gains.length > 0 && (
        <ul className="recap-gains" aria-label="Up since last time">
          {gains.slice(0, 3).map(({ name, from, to, record }) => (
            <li key={name}>{record ? <Trophy size={18} aria-label="Record" /> : <ArrowUp size={18} aria-hidden="true" />}<span><strong>{name}</strong><small>{from}</small></span><b>{to}</b></li>
          ))}
          {gains.length > 3 && <li className="recap-more">and {gains.length - 3} more</li>}
        </ul>
      )}
      {xp !== null && (
        <div className="recap-tide">
          <OrcaScene act={tide.tricks.filter(({ learned }) => learned).at(-1)?.id ?? "hoop"} scale={tide.stage.scale} />
          <p><strong>+{xp} XP for {tide.name}</strong><small>{tide.hoops >= HOOP_GOAL ? "Workout goal met this week" : `${tide.hoops} of ${HOOP_GOAL} workouts this week`}</small></p>
        </div>
      )}
      <footer className="focus-foot">
        <button type="button" className="focus-log" ref={footer} onClick={onDone}>Done</button>
        <button type="button" className="focus-finish" onClick={onUndo}>Undo finish</button>
      </footer>
    </section>
  );
}
