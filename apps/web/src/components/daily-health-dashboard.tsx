"use client";

import { Droplets, Dumbbell, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { loadGymState, workoutsInLastDays, type GymState } from "@/lib/gym/gym-model";
import {
  addWater,
  isWaterState,
  loadWaterState,
  saveWaterState,
  undoLastWaterEntry,
  waterStreak,
  waterTotalForDate,
  type WaterState,
} from "@/lib/water/water-model";
import styles from "./daily-health-dashboard.module.css";

const OPEN_GYM_EVENT = "lifeos:open-gym";
const GYM_STATE_CHANGED_EVENT = "lifeos:gym-state-changed";
const PERSONAL_STATE_APPLIED_EVENT = "lifeos:personal-state-applied";

interface PersonalStateAppliedDetail {
  namespace?: string;
  payload?: unknown;
}

function gymSummary(state: GymState): { primary: string; secondary: string } {
  if (state.activeWorkout) {
    return {
      primary: state.activeWorkout.name,
      secondary: "Workout in progress",
    };
  }

  const recent = workoutsInLastDays(state.history, 7);
  const last = state.history[0];
  if (!last) {
    return {
      primary: "Ready when you are",
      secondary: "No workouts logged yet",
    };
  }

  const lastDate = new Date(last.endedAt);
  return {
    primary: `${recent.length} workout${recent.length === 1 ? "" : "s"} this week`,
    secondary: `${last.name} · ${lastDate.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
  };
}

export function DailyHealthDashboard() {
  const [water, setWater] = useState<WaterState>(loadWaterState);
  const [gym, setGym] = useState<GymState>(loadGymState);
  const today = new Date();
  const total = waterTotalForDate(water, today);
  const progress = Math.min(100, Math.round((total / water.goalOz) * 100));
  const streak = waterStreak(water, today);
  const gymCopy = useMemo(() => gymSummary(gym), [gym]);

  useEffect(() => {
    saveWaterState(water);
  }, [water]);

  useEffect(() => {
    const refreshGym = () => setGym(loadGymState());
    const onGymChanged = (event: Event) => {
      const detail = (event as CustomEvent<GymState>).detail;
      setGym(detail ?? loadGymState());
    };
    const onPersonalState = (event: Event) => {
      const detail = (event as CustomEvent<PersonalStateAppliedDetail>).detail;
      if (detail?.namespace === "gym") refreshGym();
      if (detail?.namespace === "water" && isWaterState(detail.payload)) setWater(detail.payload);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === "lifeos.gym.v1") refreshGym();
      if (event.key === "lifeos.water.v1") setWater(loadWaterState());
    };

    window.addEventListener(GYM_STATE_CHANGED_EVENT, onGymChanged);
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onPersonalState);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refreshGym);
    return () => {
      window.removeEventListener(GYM_STATE_CHANGED_EVENT, onGymChanged);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onPersonalState);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refreshGym);
    };
  }, []);

  return (
    <section className={styles.section} aria-labelledby="daily-health-title">
      <div className={styles.heading}>
        <div>
          <h2 id="daily-health-title">Daily health</h2>
          <p>Track what you do, not another list of things to do.</p>
        </div>
      </div>

      <div className={styles.grid}>
        <article className={styles.card}>
          <div className={styles.cardTop}>
            <span className={styles.icon}><Droplets aria-hidden="true" size={20} /></span>
            <div className={styles.cardTitle}>
              <strong>Water</strong>
              <span>{streak > 0 ? `${streak} day goal streak` : "Today"}</span>
            </div>
            <strong className={styles.metric}>{total} / {water.goalOz} oz</strong>
          </div>

          <div className={styles.progressTrack} aria-label={`${progress}% of daily water goal`}>
            <span style={{ width: `${progress}%` }} />
          </div>

          <div className={styles.quickActions} aria-label="Add water">
            {[8, 16, 24].map((amount) => (
              <button key={amount} type="button" onClick={() => setWater((current) => addWater(current, amount))}>
                +{amount} oz
              </button>
            ))}
            <button
              type="button"
              className={styles.undo}
              onClick={() => setWater((current) => undoLastWaterEntry(current))}
              disabled={total <= 0}
              aria-label="Undo last water entry"
            >
              <RotateCcw aria-hidden="true" size={16} />
              <span>Undo</span>
            </button>
          </div>
        </article>

        <button
          className={`${styles.card} ${styles.gymCard}`}
          type="button"
          onClick={() => window.dispatchEvent(new Event(OPEN_GYM_EVENT))}
        >
          <div className={styles.cardTop}>
            <span className={styles.icon}><Dumbbell aria-hidden="true" size={20} /></span>
            <div className={styles.cardTitle}>
              <strong>Gym</strong>
              <span>{gymCopy.secondary}</span>
            </div>
          </div>
          <div className={styles.gymBody}>
            <strong>{gymCopy.primary}</strong>
            <span>{gym.activeWorkout ? "Continue workout" : "Open gym tracker"}</span>
          </div>
        </button>
      </div>
    </section>
  );
}
