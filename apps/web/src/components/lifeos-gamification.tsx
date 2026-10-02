"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { Flame, Focus, GraduationCap, Home, Sparkles, StickyNote, Trophy, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

const TRACKER_STORAGE_KEY = "lifeos.trackers.v1";
const STUDY_STORAGE_KEY = "lifeos.study.v1";
const XP_PER_LEVEL = 250;

type TrackerType = "done" | "number" | "time" | "lastDone";

type Tracker = {
  id: string;
  name: string;
  category: string;
  type: TrackerType;
  unit?: string;
  goal?: number;
  intervalDays?: number;
  logs?: Record<string, number>;
  lastDone?: string;
};

type Snapshot = {
  trackers: Tracker[];
  study: Record<string, Record<string, number>>;
};

type Score = {
  xpToday: number;
  totalXp: number;
  level: number;
  levelXp: number;
  streak: number;
  completedDaily: number;
  dailyTotal: number;
  attention: number;
  studyHours: number;
  nextAction?: string;
};

function dateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function readSnapshot(): Snapshot {
  try {
    const trackerRaw = profileLocalStorage().getItem(TRACKER_STORAGE_KEY);
    const trackerParsed = trackerRaw ? JSON.parse(trackerRaw) as { trackers?: unknown } : {};
    const trackers = Array.isArray(trackerParsed.trackers) ? trackerParsed.trackers as Tracker[] : [];
    const studyRaw = profileLocalStorage().getItem(STUDY_STORAGE_KEY);
    const studyParsed = studyRaw ? JSON.parse(studyRaw) as unknown : {};
    const study = studyParsed && typeof studyParsed === "object" && !Array.isArray(studyParsed)
      ? studyParsed as Record<string, Record<string, number>>
      : {};
    return { trackers, study };
  } catch {
    return { trackers: [], study: {} };
  }
}

function trackerMet(tracker: Tracker, day: string): boolean {
  const value = tracker.logs?.[day] ?? 0;
  if (tracker.type === "done" || tracker.type === "lastDone") return value >= 1;
  if (tracker.goal === undefined) return value > 0;
  return value >= tracker.goal;
}

function daysSince(value?: string): number | null {
  if (!value) return null;
  const then = new Date(`${value}T12:00:00`);
  const today = new Date(`${dateKey()}T12:00:00`);
  if (!Number.isFinite(then.getTime())) return null;
  return Math.max(0, Math.floor((today.getTime() - then.getTime()) / 86_400_000));
}

function needsAttention(tracker: Tracker, today: string): boolean {
  if (tracker.type === "lastDone") {
    const age = daysSince(tracker.lastDone);
    return age === null || age >= (tracker.intervalDays ?? 1);
  }
  return !trackerMet(tracker, today) && (tracker.type === "done" || tracker.goal !== undefined);
}

function xpForDay(snapshot: Snapshot, day: string): number {
  const trackerXp = snapshot.trackers.reduce((sum, tracker) => {
    if (!trackerMet(tracker, day)) return sum;
    return sum + (tracker.type === "lastDone" ? 15 : 10);
  }, 0);
  const studyHours = Object.values(snapshot.study[day] ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
  return trackerXp + Math.min(80, Math.round(studyHours * 20));
}

function wonDay(snapshot: Snapshot, day: string): boolean {
  const daily = snapshot.trackers.filter((tracker) => tracker.type !== "lastDone" && (tracker.type === "done" || tracker.goal !== undefined));
  const completed = daily.filter((tracker) => trackerMet(tracker, day)).length;
  const ratio = daily.length > 0 ? completed / daily.length : 0;
  const studyHours = Object.values(snapshot.study[day] ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);
  return ratio >= 0.6 || studyHours >= 1.5;
}

function scoreSnapshot(snapshot: Snapshot): Score {
  const today = dateKey();
  const daily = snapshot.trackers.filter((tracker) => tracker.type !== "lastDone" && (tracker.type === "done" || tracker.goal !== undefined));
  const completedDaily = daily.filter((tracker) => trackerMet(tracker, today)).length;
  const attentionTrackers = snapshot.trackers.filter((tracker) => needsAttention(tracker, today));
  const studyHours = Object.values(snapshot.study[today] ?? {}).reduce((sum, value) => sum + (Number(value) || 0), 0);

  const days = new Set<string>();
  for (const tracker of snapshot.trackers) for (const day of Object.keys(tracker.logs ?? {})) days.add(day);
  for (const day of Object.keys(snapshot.study)) days.add(day);
  days.add(today);
  const totalXp = Array.from(days).reduce((sum, day) => sum + xpForDay(snapshot, day), 0);

  let streak = 0;
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);
  if (!wonDay(snapshot, dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (streak < 365 && wonDay(snapshot, dateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  const next = [...attentionTrackers].sort((a, b) => {
    const aAge = a.type === "lastDone" ? daysSince(a.lastDone) ?? 999 : 0;
    const bAge = b.type === "lastDone" ? daysSince(b.lastDone) ?? 999 : 0;
    return bAge - aAge;
  })[0];

  return {
    xpToday: xpForDay(snapshot, today),
    totalXp,
    level: Math.floor(totalXp / XP_PER_LEVEL) + 1,
    levelXp: totalXp % XP_PER_LEVEL,
    streak,
    completedDaily,
    dailyTotal: daily.length,
    attention: attentionTrackers.length,
    studyHours,
    ...(next ? { nextAction: next.name } : {}),
  };
}

function clickFilter(label: string): void {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(".tracker-filters button"));
  buttons.find((button) => button.textContent?.trim().startsWith(label))?.click();
}

function scrollToSelector(selector: string): void {
  document.querySelector(selector)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

export function LifeOSGamification() {
  const [snapshot, setSnapshot] = useState<Snapshot>({ trackers: [], study: {} });
  const [progressOpen, setProgressOpen] = useState(false);
  const lastSerialized = useRef("");

  useEffect(() => {
    const refresh = () => {
      const next = readSnapshot();
      const serialized = JSON.stringify(next);
      if (serialized === lastSerialized.current) return;
      lastSerialized.current = serialized;
      setSnapshot(next);
    };
    refresh();
    const interval = window.setInterval(refresh, 800);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const score = useMemo(() => scoreSnapshot(snapshot), [snapshot]);
  const levelProgress = Math.round((score.levelXp / XP_PER_LEVEL) * 100);

  function openToday() {
    clickFilter("All");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openFocus() {
    clickFilter("Needs attention");
    window.setTimeout(() => scrollToSelector(".tracker-groups"), 40);
  }

  function openStudy() {
    clickFilter("All");
    window.setTimeout(() => scrollToSelector(".study-panel"), 40);
  }

  function openNotes() {
    window.dispatchEvent(new Event("lifeos:open-notes"));
  }

  return (
    <>
      <aside className="lifeos-game-dock" aria-label="LifeOS quick navigation">
        <button className="lifeos-score-button" type="button" onClick={() => setProgressOpen(true)} aria-label="Open LifeOS progress">
          <span className="lifeos-level-badge">{score.level}</span>
          <span className="lifeos-score-copy"><strong>Level {score.level}</strong><small>{score.xpToday} XP today</small></span>
          <span className="lifeos-mini-progress" aria-hidden="true"><span style={{ width: `${levelProgress}%` }} /></span>
        </button>
        <nav className="lifeos-dock-actions">
          <button type="button" onClick={openToday}><Home size={18} aria-hidden="true" /><span>Today</span></button>
          <button type="button" data-alert={score.attention > 0} onClick={openFocus}><Focus size={18} aria-hidden="true" /><span>Focus</span>{score.attention > 0 && <b>{score.attention}</b>}</button>
          <button type="button" onClick={openStudy}><GraduationCap size={18} aria-hidden="true" /><span>Study</span></button>
          <button type="button" onClick={openNotes}><StickyNote size={18} aria-hidden="true" /><span>Notes</span></button>
          <button type="button" onClick={() => setProgressOpen(true)}><Trophy size={18} aria-hidden="true" /><span>Progress</span></button>
        </nav>
      </aside>

      {progressOpen && (
        <div className="lifeos-progress-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setProgressOpen(false); }}>
          <section className="lifeos-progress-sheet" role="dialog" aria-modal="true" aria-labelledby="lifeos-progress-title">
            <header>
              <div><span>LifeOS progress</span><h2 id="lifeos-progress-title">Level {score.level}</h2></div>
              <button type="button" aria-label="Close progress" onClick={() => setProgressOpen(false)}><X size={19} /></button>
            </header>

            <div className="lifeos-level-track" aria-label={`${levelProgress}% to next level`}><span style={{ width: `${levelProgress}%` }} /></div>
            <div className="lifeos-level-caption"><span>{score.levelXp} XP</span><span>{XP_PER_LEVEL} XP to level {score.level + 1}</span></div>

            <div className="lifeos-progress-grid">
              <article><Flame size={18} aria-hidden="true" /><div><strong>{score.streak} day</strong><span>win streak</span></div></article>
              <article><Sparkles size={18} aria-hidden="true" /><div><strong>{score.xpToday} XP</strong><span>earned today</span></div></article>
              <article><Trophy size={18} aria-hidden="true" /><div><strong>{score.totalXp} XP</strong><span>all time</span></div></article>
            </div>

            <div className="lifeos-today-card">
              <div><span>Daily targets</span><strong>{score.completedDaily} / {score.dailyTotal}</strong></div>
              <div><span>Study</span><strong>{Number.isInteger(score.studyHours) ? score.studyHours : score.studyHours.toFixed(1)} hr</strong></div>
              <div><span>Needs attention</span><strong>{score.attention}</strong></div>
            </div>

            <button className="lifeos-focus-cta" type="button" onClick={() => { setProgressOpen(false); openFocus(); }}>
              <span>{score.nextAction ? `Next: ${score.nextAction}` : "Everything important is handled"}</span>
              <strong>{score.nextAction ? "Focus now" : "Nice"}</strong>
            </button>
          </section>
        </div>
      )}
    </>
  );
}