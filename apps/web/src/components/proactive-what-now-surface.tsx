"use client";

import { CalendarClock, Check, Clock3, MapPin, Play, Route, SkipForward } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { classifyGap } from "@/lib/planning/gap-intelligence";
import { getNextContext } from "@/lib/planning/next-context";
import { getWhatNow } from "@/lib/planning/what-now";
import styles from "./proactive-what-now-surface.module.css";

function formatTime(value?: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
}

function clickSessionAction(sessionId: string, label: string): boolean {
  const row = document.querySelector<HTMLElement>(`[data-work-session-id="${CSS.escape(sessionId)}"]`);
  if (!row) return false;
  const button = [...row.querySelectorAll<HTMLButtonElement>("button")]
    .find((candidate) => candidate.textContent?.trim().toLowerCase().includes(label.toLowerCase()));
  if (!button) return false;
  button.click();
  return true;
}

export function ProactiveWhatNowSurface() {
  const store = useLifeOSStore();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.lifeosProactiveWhatNow = "true";
    let frame = 0;
    let mountedHost: HTMLElement | null = null;

    const sync = () => {
      frame = 0;
      const focus = document.querySelector<HTMLElement>(".today-view .focus-strip");
      if (!focus?.parentElement) {
        setHost(null);
        return;
      }
      if (!mountedHost || !mountedHost.isConnected) {
        mountedHost = document.createElement("div");
        mountedHost.dataset.lifeosProactiveWhatNowHost = "true";
      }
      if (mountedHost.parentElement !== focus.parentElement || mountedHost.nextElementSibling !== focus) {
        focus.parentElement.insertBefore(mountedHost, focus);
      }
      setHost((current) => current === mountedHost ? current : mountedHost);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(sync);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      mountedHost?.remove();
      delete root.dataset.lifeosProactiveWhatNow;
    };
  }, []);

  const whatNow = useMemo(() => getWhatNow(store.data, now), [store.data, now]);
  const nextContext = useMemo(() => getNextContext(store.data, now), [store.data, now]);
  const priorityMinutes = useMemo(() => store.data.tasks
    .filter((task) => !task.completed && task.priority === "high")
    .reduce((total, task) => total + Math.max(0, task.estimatedMinutes ?? 0), 0), [store.data.tasks]);

  if (!host) return null;

  const start = whatNow.kind === "open" ? undefined : whatNow.start;
  const end = whatNow.kind === "open" ? undefined : whatNow.end;
  const sessionId = whatNow.kind === "planned_session" || whatNow.kind === "in_progress_session"
    ? whatNow.id
    : whatNow.kind === "next_item" && whatNow.itemType === "workSession"
      ? whatNow.id
      : null;
  const session = sessionId ? store.data.workSessions.find((item) => item.id === sessionId) : undefined;

  let gap = null;
  if (whatNow.kind === "next_item") {
    const minutes = Math.max(0, Math.floor((Date.parse(whatNow.start) - now.getTime()) / 60_000));
    if (minutes > 0) {
      gap = classifyGap({
        start: now.toISOString(),
        end: whatNow.start,
        minutes,
        afterLocation: nextContext.kind === "next" ? nextContext.location : undefined,
        highPriorityWorkMinutes: priorityMinutes,
      });
    }
  }

  const label = whatNow.kind === "current_event"
    ? "Now"
    : whatNow.kind === "in_progress_session"
      ? "In progress"
      : whatNow.kind === "planned_session"
        ? "Scheduled now"
        : whatNow.kind === "next_item"
          ? "Next"
          : "Open";
  const title = whatNow.kind === "open" ? "Nothing scheduled right now" : whatNow.title;
  const location = nextContext.kind !== "open" && nextContext.title === title ? nextContext.location : undefined;
  const leaveBy = nextContext.kind === "next" && nextContext.title === title ? formatTime(nextContext.leaveBy) : null;

  function execute(label: string, success: string) {
    if (!sessionId || !clickSessionAction(sessionId, label)) {
      setActionMessage("Open the committed plan to manage this session.");
      return;
    }
    setActionMessage(success);
  }

  return createPortal(
    <section className={styles.card} aria-label="What should I do now">
      <div className={styles.topline}>
        <span className={styles.kicker}><Clock3 aria-hidden="true" size={16} />{label}</span>
        {start && end && <span>{formatTime(start)} to {formatTime(end)}</span>}
      </div>
      <div className={styles.main}>
        <div>
          <h2>{title}</h2>
          {whatNow.kind === "open" && <p>{whatNow.message}</p>}
          {location && <p className={styles.context}><MapPin aria-hidden="true" size={15} />{location}</p>}
          {leaveBy && <p className={styles.context}><Route aria-hidden="true" size={15} />Leave by {leaveBy}</p>}
        </div>
        {gap && (
          <aside className={styles.gap} data-use={gap.use}>
            <span>{gap.usableMinutes} min usable</span>
            <strong>{gap.title}</strong>
            <p>{gap.reason}</p>
          </aside>
        )}
      </div>

      {session && (
        <div className={styles.actions} aria-label="Current session actions">
          {session.status === "planned" && (
            <button type="button" onClick={() => execute("Start", "Starting this session.")}>
              <Play aria-hidden="true" size={14} fill="currentColor" />Start
            </button>
          )}
          {session.status === "in_progress" && (
            <button type="button" className={styles.primary} onClick={() => execute("Complete", "Marked complete.")}>
              <Check aria-hidden="true" size={15} />Done
            </button>
          )}
          {session.status === "planned" && (
            <>
              <button type="button" onClick={() => execute("Move", "Choose a better time in the move sheet.")}>
                <CalendarClock aria-hidden="true" size={14} />Move
              </button>
              <button type="button" onClick={() => execute("Skip", "Skipped this session.")}>
                <SkipForward aria-hidden="true" size={14} />Skip
              </button>
            </>
          )}
        </div>
      )}
      {actionMessage && <p className={styles.status} role="status">{actionMessage}</p>}
    </section>,
    host,
  );
}
