"use client";

import { CalendarClock, Check, Clock3, MapPin, SkipForward, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { formatTime, isSameLocalDay } from "@/lib/dates/calendar";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { classifyGap } from "@/lib/planning/gap-intelligence";
import { getNextContext } from "@/lib/planning/next-context";
import { getWhatNow } from "@/lib/planning/what-now";
import { DEFAULT_PREFERENCES, loadPreferences } from "@/lib/preferences/preferences";
import styles from "./proactive-what-now-surface.module.css";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";

function selectedDate(): Date {
  try {
    const raw = window.sessionStorage.getItem(SELECTED_DATE_STORAGE_KEY);
    if (raw) {
      const parsed = new Date(raw);
      if (Number.isFinite(parsed.getTime())) return parsed;
    }
  } catch {
    // Selected-date restoration is optional.
  }
  return new Date();
}

function clickCommittedAction(sessionId: string, label: string): boolean {
  const row = document.querySelector<HTMLElement>(`[data-work-session-id="${CSS.escape(sessionId)}"]`);
  const button = [...(row?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
    .find((candidate) => candidate.textContent?.trim().toLowerCase().includes(label.toLowerCase()));
  button?.click();
  return Boolean(button);
}

function clickPlanMyDay(): boolean {
  const button = [...document.querySelectorAll<HTMLButtonElement>(".today-view button")]
    .find((candidate) => candidate.textContent?.trim().toLowerCase().includes("plan my day"));
  button?.click();
  return Boolean(button);
}

export function ProactiveWhatNowSurface() {
  const store = useLifeOSStore();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [preferences] = useState(() => {
    if (typeof window === "undefined") return DEFAULT_PREFERENCES;
    return loadPreferences(window.localStorage);
  });

  useEffect(() => {
    let insertedHost: HTMLElement | null = null;
    let frame = 0;
    const sync = () => {
      frame = 0;
      const today = document.querySelector<HTMLElement>(".today-view");
      const strip = today?.querySelector<HTMLElement>(".day-strip");
      if (!today || !strip) {
        setHost(null);
        return;
      }
      if (!insertedHost || !insertedHost.isConnected) {
        insertedHost = document.createElement("div");
        insertedHost.dataset.lifeosProactiveWhatNowHost = "true";
        strip.insertAdjacentElement("afterend", insertedHost);
      }
      setHost(insertedHost);
      setSelectionVersion((value) => value + 1);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-pressed", "data-active-view"] });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      insertedHost?.remove();
      delete document.documentElement.dataset.lifeosProactiveWhatNowToday;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const chosenDate = useMemo(() => {
    void selectionVersion;
    return selectedDate();
  }, [selectionVersion]);
  const isToday = isSameLocalDay(chosenDate, clock);

  useEffect(() => {
    if (isToday && host) document.documentElement.dataset.lifeosProactiveWhatNowToday = "true";
    else delete document.documentElement.dataset.lifeosProactiveWhatNowToday;
    return () => { delete document.documentElement.dataset.lifeosProactiveWhatNowToday; };
  }, [host, isToday]);

  if (!host || !isToday || store.loading) return null;

  const nowResult = getWhatNow(store.data, clock);
  const nextContext = getNextContext(store.data, clock);
  const highPriorityMinutes = store.data.tasks
    .filter((task) => !task.completed && (task.priority === "high" || (task.due && Date.parse(task.due) <= clock.getTime() + 72 * 60 * 60 * 1000)))
    .reduce((sum, task) => sum + Math.max(0, task.estimatedMinutes ?? 0), 0);
  const gap = nextContext.kind === "next" && nextContext.start
    ? classifyGap({
        start: clock.toISOString(),
        end: nextContext.start,
        minutes: Math.max(0, Math.round((Date.parse(nextContext.start) - clock.getTime()) / 60_000)),
        afterLocation: nextContext.location,
        highPriorityWorkMinutes: highPriorityMinutes,
      })
    : undefined;

  const sessionId = nowResult.kind === "in_progress_session" || nowResult.kind === "planned_session"
    ? nowResult.id
    : nowResult.kind === "next_item" && nowResult.itemType === "workSession"
      ? nowResult.id
      : undefined;
  const isInProgress = nowResult.kind === "in_progress_session";
  const isPlannedSession = nowResult.kind === "planned_session"
    || (nowResult.kind === "next_item" && nowResult.itemType === "workSession");
  const title = nowResult.kind === "open" ? "You’re open right now" : nowResult.title;
  const timeLine = nowResult.kind === "open"
    ? nowResult.message
    : `${formatTime(new Date(nowResult.start), preferences.timeFormat)} to ${formatTime(new Date(nowResult.end), preferences.timeFormat)}`;

  function runCommittedAction(label: string) {
    if (!sessionId) return;
    if (clickCommittedAction(sessionId, label)) {
      window.setTimeout(() => void store.refresh(), 350);
    }
  }

  return createPortal(
    <section className={styles.card} aria-labelledby="proactive-what-now-title">
      <div className={styles.main}>
        <div className={styles.kicker}>
          <Sparkles aria-hidden="true" size={15} />
          <span>What now</span>
        </div>
        <h2 id="proactive-what-now-title">{title}</h2>
        <p className={styles.time}><Clock3 aria-hidden="true" size={15} /> {timeLine}</p>
        {nextContext.kind === "next" && (
          <div className={styles.context}>
            <span><CalendarClock aria-hidden="true" size={14} />Next: {nextContext.title}{nextContext.minutesUntilStart !== undefined ? ` in ${nextContext.minutesUntilStart} min` : ""}</span>
            {nextContext.location && <span><MapPin aria-hidden="true" size={14} />{nextContext.location}</span>}
            {nextContext.leaveBy && <strong>Leave by {formatTime(new Date(nextContext.leaveBy), preferences.timeFormat)}</strong>}
          </div>
        )}
        {gap && nowResult.kind === "open" && (
          <div className={styles.gap} data-use={gap.use}>
            <strong>{gap.title}</strong>
            <span>{gap.usableMinutes} usable min</span>
            <p>{gap.reason}</p>
          </div>
        )}
      </div>

      <div className={styles.actions} aria-label="What Now actions">
        {isInProgress && sessionId && (
          <button type="button" onClick={() => runCommittedAction("complete")}>
            <Check aria-hidden="true" size={15} />Done
          </button>
        )}
        {isPlannedSession && sessionId && (
          <>
            <button type="button" onClick={() => runCommittedAction("move")}>
              <CalendarClock aria-hidden="true" size={15} />Move
            </button>
            <button type="button" onClick={() => runCommittedAction("skip")}>
              <SkipForward aria-hidden="true" size={15} />Skip
            </button>
          </>
        )}
        <button type="button" onClick={() => clickPlanMyDay()}>
          <Sparkles aria-hidden="true" size={15} />Replan
        </button>
      </div>
    </section>,
    host,
  );
}
