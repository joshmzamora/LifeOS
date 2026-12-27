"use client";

import { ChevronRight, MapPin, Moon, Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  formatGymDate,
  exerciseStrengthTrend,
  formatWorkoutDuration,
  type ExerciseRecord,
  type GymState,
  type GymUnit,
} from "@/lib/gym/gym-model";
import { MuscleMap } from "./gym-illustrations";
import { trainingReport, type ReportDays } from "@/lib/gym/gym-training";
import type { NativeGymPrefs } from "@/lib/gym/gym-native-preferences";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

interface GymProgressViewProps {
  state: GymState;
  prefs: NativeGymPrefs;
  records: ExerciseRecord[];
  bodyweightInput: string;
  locationStatus: string | null;
  locationSettingsEnabled: boolean;
  onSwitchUnit(unit: GymUnit): void;
  onBodyweightInput(value: string): void;
  onAddBodyweight(): void;
  onToggleKeepAwake(): void;
  onSetCurrentGymLocation(): void;
  onLocationRadius(radiusMeters: number): void;
}

export function GymProgressView({
  state,
  prefs,
  records,
  bodyweightInput,
  locationStatus,
  locationSettingsEnabled,
  onSwitchUnit,
  onBodyweightInput,
  onAddBodyweight,
  onToggleKeepAwake,
  onSetCurrentGymLocation,
  onLocationRadius,
}: GymProgressViewProps) {
  const [exerciseId, setExerciseId] = useState("");
  const [metric, setMetric] = useState<"bestWeight" | "totalVolume">("bestWeight");
  const selectedExerciseId = records.some((record) => record.exerciseId === exerciseId) ? exerciseId : records[0]?.exerciseId ?? "";
  const selectedRecord = records.find((record) => record.exerciseId === selectedExerciseId);
  const points = useMemo(() => exerciseStrengthTrend(state.history, selectedExerciseId, 8), [state.history, selectedExerciseId]);
  const change = points.length < 2 ? null : Math.round((points.at(-1)![metric] - points.at(-2)![metric]) * 100) / 100;
  const measure = metric === "bestWeight" ? state.unit : `${state.unit} × reps`;
  const peak = Math.max(1, ...points.map((point) => point[metric]));
  const latestWeights = state.bodyweight.slice(0, 8).reverse();
  const weightValues = latestWeights.map((entry) => entry.weight);
  const weightMin = weightValues.length ? Math.min(...weightValues) : 0;
  const weightMax = weightValues.length ? Math.max(...weightValues) : 0;
  const weightRange = Math.max(1, weightMax - weightMin);
  const latestWeight = state.bodyweight[0]?.weight;

  return (
    <div className={styles.screen}>
      <TrainingReport state={state} />

      <section className={styles.nativeSection} aria-label="Exercise progression">
        <div className={styles.sectionTitle}><strong>Exercise progression</strong></div>
        {records.length === 0 ? <div className={styles.emptyInline}>Log a set with weight to see how it grows.</div> : (
          <div className="gym-trend">
            <label className="gym-trend-select">Exercise
              <select aria-label="Choose an exercise for progress" value={selectedExerciseId} onChange={(event) => setExerciseId(event.target.value)}>
                {records.map((record) => <option key={record.exerciseId} value={record.exerciseId}>{record.name}</option>)}
              </select>
            </label>
            <div className="lifeos-segmented gym-trend-metrics" role="group" aria-label="Progress metric">
              <button type="button" aria-pressed={metric === "bestWeight"} onClick={() => setMetric("bestWeight")}>Best weight</button>
              <button type="button" aria-pressed={metric === "totalVolume"} onClick={() => setMetric("totalVolume")}>Total volume</button>
            </div>
            {change !== null && <p role="status">{change === 0 ? "Same as last time" : `${Math.abs(change).toLocaleString()} ${measure} ${change > 0 ? "more" : "less"} than last time`}</p>}
            <p className="gym-trend-context">{points.length === 1 ? "Last workout" : `Last ${points.length} workouts`} · {state.unit}{metric === "totalVolume" ? " × reps" : ""}</p>
            <ol className="gym-trend-bars" aria-label={`${selectedRecord?.name} ${metric === "bestWeight" ? "top weight" : "workout volume"} history`}>
              {points.map((point) => (
                <li key={point.workoutId} aria-label={`${formatGymDate(point.date)}: ${point[metric].toLocaleString()} ${measure}`}>
                  <strong>{point[metric].toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
                  <span className="gym-trend-track"><span style={{ height: `${Math.max(6, Math.round(point[metric] / peak * 100))}%` }} /></span>
                  <small>{formatGymDate(point.date)}</small>
                </li>
              ))}
            </ol>
            {points.length < 2 && <p className="gym-trend-context">Log more workouts to compare sessions.</p>}
          </div>
        )}
      </section>

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}><strong>Bodyweight{latestWeight ? ` · ${latestWeight} ${state.unit}` : ""}</strong><div className={`lifeos-segmented ${styles.unitSwitch}`}><button type="button" data-active={state.unit === "lb"} aria-pressed={state.unit === "lb"} onClick={() => onSwitchUnit("lb")}>lb</button><button type="button" data-active={state.unit === "kg"} aria-pressed={state.unit === "kg"} onClick={() => onSwitchUnit("kg")}>kg</button></div></div>
        <div className={styles.weightEntry}><input inputMode="decimal" value={bodyweightInput} placeholder={`Weight (${state.unit})`} aria-label={`Weight in ${state.unit}`} onChange={(event) => onBodyweightInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") onAddBodyweight(); }} /><button type="button" onClick={onAddBodyweight}>Log</button></div>
        {latestWeights.length > 0 && (
          <div className={styles.weightChart} aria-label="Bodyweight trend">
            {latestWeights.map((entry) => {
              const height = 28 + ((entry.weight - weightMin) / weightRange) * 50;
              return <div key={entry.id}><span style={{ height: `${height}px` }} /><small>{new Date(entry.date).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })}</small></div>;
            })}
          </div>
        )}
      </section>

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}><strong>Personal records · {records.length}</strong><Trophy size={18} aria-hidden="true" /></div>
        <div className={styles.prList}>
          {records.length === 0 ? <div className={styles.emptyInline}>No records yet</div> : records.slice(0, 12).map((record) => (
            <div key={record.exerciseId}><span><strong>{record.name}</strong><small>{formatGymDate(record.lastPerformedAt)}</small></span><em>{record.heaviestWeight || "—"} {state.unit}</em></div>
          ))}
        </div>
      </section>

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}><strong>Gym settings</strong></div>
        <div className={styles.settingsList}>
          <button type="button" onClick={onToggleKeepAwake}>
            <span className={styles.rowIcon}><Moon size={18} aria-hidden="true" /></span>
            <span className={styles.rowCopy}><strong>Keep screen awake</strong><small>{prefs.keepAwake ? "During workouts" : "Off"}</small></span>
            <span className={styles.switch} data-on={prefs.keepAwake}><i /></span>
          </button>
          {locationSettingsEnabled && (
            <>
              <button type="button" onClick={onSetCurrentGymLocation}>
                <span className={styles.rowIcon}><MapPin size={18} aria-hidden="true" /></span>
                <span className={styles.rowCopy}><strong>Gym location</strong><small>{locationStatus ?? (state.location ? "Saved" : "Not set")}</small></span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
              {state.location && (
                <label className={styles.settingSelect}>
                  <span>Auto-open radius</span>
                  <select value={state.location.radiusMeters} onChange={(event) => onLocationRadius(Number(event.target.value))}><option value={100}>100 m</option><option value={180}>180 m</option><option value={250}>250 m</option><option value={400}>400 m</option></select>
                </label>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function TrainingReport({ state }: { state: GymState }) {
  const [days, range] = useState<ReportDays>(7);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(refresh, Math.max(1, midnight.getTime() - Date.now()));
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [now]);
  const [selected, select] = useState("");
  const { history, customExercises } = state;
  const { current, previous, groups } = useMemo(() =>
    trainingReport({ history, customExercises }, days, now), [history, customExercises, days, now]);
  const peak = groups[0]?.count || 1;
  const expanded = groups.find(row => row.muscle === selected);
  const delta = current.sets - previous.sets;
  return <section aria-label="Training report" className="gym-report">
    <div className="lifeos-segmented" role="group" aria-label="Report range">
      {([7, 30, 90, 0] as const).map(value => <button key={value} type="button" aria-pressed={value === days}
        onClick={() => { range(value); select(""); }}>{value ? value + " days" : "All time"}</button>)}
    </div>
    <div className={styles.progressCards} aria-live="polite">
      <div><strong>{current.sessions}</strong><span>{current.sessions === 1 ? "workout" : "workouts"}{days > 0 ? ` in ${days} days` : " all time"}</span></div>
      <div><strong>{current.sets}</strong><span>Strength sets</span></div>
      <div><strong>{Math.round(current.volume).toLocaleString()}</strong><span>{state.unit} lifted</span></div>
      <div><strong>{formatWorkoutDuration(current.minutes)}</strong><span>Training time</span></div>
    </div>
    {days > 0 && previous.sessions > 0 && <p>{delta === 0 ? "Same number of sets as" : `${Math.abs(delta)} ${delta > 0 ? "more" : "fewer"} ${Math.abs(delta) === 1 ? "set" : "sets"} than`} the previous {days} days.</p>}
    {groups.length > 0 && <div className="gym-breakdown">
      <header><div><h3>Sets by muscle</h3><p>Primary muscle only. Warm-ups and cardio excluded.</p></div>
        {current.sets > 0 && <MuscleMap muscles={expanded ? [expanded.muscle] : groups.filter(row => row.count).map(row => row.muscle)} />}</header>
      {groups.map(row => <div key={row.muscle}>
        <button type="button" aria-expanded={row === expanded} onClick={() => select(row === expanded ? "" : row.muscle)}>
          <span>{row.muscle}</span><span className="gym-meter"><b style={{ transform: `scaleX(${row.count / peak})` }} /></span>
          <strong>{row.count}</strong><ChevronRight size={16} aria-hidden="true" />
        </button>
        {row === expanded && <div className="gym-contributors">
          {[...row.lifts].sort((a,b) => b[1] - a[1]).map(([name, count]) => <p key={name}>{name}<strong>{count}</strong></p>)}
          {days > 0 && <p>Previous {days} days<strong>{row.prior}</strong></p>}
        </div>}
      </div>)}
    </div>}
  </section>;
}
