"use client";

import { ChevronRight, MapPin, Moon, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import {
  formatGymDate,
  exerciseStrengthTrend,
  workoutVolume,
  type ExerciseRecord,
  type GymState,
  type GymUnit,
  type GymWorkoutLog,
} from "@/lib/gym/gym-model";
import type { NativeGymPrefs } from "@/lib/gym/gym-native-preferences";
import { gymSurfaceStyles as styles } from "@/components/lifeos-style-classes";

interface GymProgressViewProps {
  state: GymState;
  prefs: NativeGymPrefs;
  records: ExerciseRecord[];
  recentSeven: GymWorkoutLog[];
  recentThirty: GymWorkoutLog[];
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
  recentSeven,
  recentThirty,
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
  const thirtyDayVolume = useMemo(() => recentThirty.reduce((total, workout) => total + workoutVolume(workout), 0), [recentThirty]);

  return (
    <div className={styles.screen}>
      <div className={styles.progressCards}>
        <div><strong>{recentSeven.length}</strong><span>{recentSeven.length === 1 ? "workout" : "workouts"} in 7 days</span></div>
        <div><strong>{Math.round(thirtyDayVolume).toLocaleString()}</strong><span>{state.unit} lifted in 30 days</span></div>
        <div><strong>{records.length}</strong><span>{records.length === 1 ? "record" : "records"}</span></div>
        <div><strong>{latestWeight ? `${latestWeight}` : "—"}</strong><span>{state.unit} bodyweight</span></div>
      </div>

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
        <div className={styles.sectionTitle}><strong>Bodyweight</strong><div className={`lifeos-segmented ${styles.unitSwitch}`}><button type="button" data-active={state.unit === "lb"} aria-pressed={state.unit === "lb"} onClick={() => onSwitchUnit("lb")}>lb</button><button type="button" data-active={state.unit === "kg"} aria-pressed={state.unit === "kg"} onClick={() => onSwitchUnit("kg")}>kg</button></div></div>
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
        <div className={styles.sectionTitle}><strong>Personal records</strong><Trophy size={18} aria-hidden="true" /></div>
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
