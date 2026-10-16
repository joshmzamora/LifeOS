"use client";

import { Bell, BellOff, ChevronRight, MapPin, Moon, Trophy } from "lucide-react";
import {
  formatGymDate,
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
  notificationStatus: "idle" | "granted" | "denied";
  locationStatus: string | null;
  locationSettingsEnabled: boolean;
  onSwitchUnit(unit: GymUnit): void;
  onBodyweightInput(value: string): void;
  onAddBodyweight(): void;
  onToggleRestAlerts(): void;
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
  notificationStatus,
  locationStatus,
  locationSettingsEnabled,
  onSwitchUnit,
  onBodyweightInput,
  onAddBodyweight,
  onToggleRestAlerts,
  onToggleKeepAwake,
  onSetCurrentGymLocation,
  onLocationRadius,
}: GymProgressViewProps) {
  const latestWeights = state.bodyweight.slice(0, 8).reverse();
  const weightValues = latestWeights.map((entry) => entry.weight);
  const weightMin = weightValues.length ? Math.min(...weightValues) : 0;
  const weightMax = weightValues.length ? Math.max(...weightValues) : 0;
  const weightRange = Math.max(1, weightMax - weightMin);
  const latestWeight = state.bodyweight[0]?.weight;
  const thirtyDayVolume = recentThirty.reduce((total, workout) => total + workoutVolume(workout), 0);

  return (
    <div className={styles.screen}>
      <div className={styles.progressCards}>
        <div><strong>{recentSeven.length}</strong><span>7 days</span></div>
        <div><strong>{Math.round(thirtyDayVolume).toLocaleString()}</strong><span>30d volume</span></div>
        <div><strong>{records.length}</strong><span>PR lifts</span></div>
        <div><strong>{latestWeight ? `${latestWeight}` : "—"}</strong><span>Bodyweight {state.unit}</span></div>
      </div>

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}><strong>Bodyweight</strong><div className={styles.unitSwitch}><button type="button" data-active={state.unit === "lb"} onClick={() => onSwitchUnit("lb")}>lb</button><button type="button" data-active={state.unit === "kg"} onClick={() => onSwitchUnit("kg")}>kg</button></div></div>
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
          {records.length === 0 ? <div className={styles.emptyInline}>No PRs yet</div> : records.slice(0, 12).map((record) => (
            <div key={record.exerciseId}><span><strong>{record.name}</strong><small>{formatGymDate(record.lastPerformedAt)}</small></span><em>{record.heaviestWeight || "—"} {state.unit}</em></div>
          ))}
        </div>
      </section>

      <section className={styles.nativeSection}>
        <div className={styles.sectionTitle}><strong>Gym settings</strong></div>
        <div className={styles.settingsList}>
          <button type="button" onClick={onToggleRestAlerts}>
            <span className={styles.rowIcon}>{prefs.restAlerts ? <Bell size={18} aria-hidden="true" /> : <BellOff size={18} aria-hidden="true" />}</span>
            <span className={styles.rowCopy}><strong>Rest alerts</strong><small>{notificationStatus === "denied" ? "Permission unavailable" : prefs.restAlerts ? "On" : "Off"}</small></span>
            <span className={styles.switch} data-on={prefs.restAlerts}><i /></span>
          </button>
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
