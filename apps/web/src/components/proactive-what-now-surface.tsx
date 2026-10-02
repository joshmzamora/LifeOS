"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import type { LifeChangeProposal } from "@lifeos/commands";
import {
  AlertCircle,
  CalendarClock,
  Check,
  Clock3,
  Dumbbell,
  FileText,
  Hourglass,
  ListTodo,
  MapPin,
  MoreHorizontal,
  Play,
  SkipForward,
  Sparkles,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/components/workspace-personal-state-sync";
import { LIFEOS_CORE_NAVIGATE_EVENT, type AppView } from "@/components/navigation";
import { formatTime, isSameLocalDay } from "@/lib/dates/calendar";
import { loadGymState } from "@/lib/gym/gym-model";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { LifeNote } from "@/lib/notes/note-model";
import { relevantNoteForEvent } from "@/lib/notes/note-relevance";
import { listNotes } from "@/lib/notes/notes-repository";
import { recommendNow, type ContextualSuggestion } from "@/lib/planning/contextual-now";
import { classifyGap } from "@/lib/planning/gap-intelligence";
import { getNextContext } from "@/lib/planning/next-context";
import { getWhatNow } from "@/lib/planning/what-now";
import { DEFAULT_PREFERENCES, loadPreferences } from "@/lib/preferences/preferences";
import styles from "./proactive-what-now-surface.module.css";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const INTERRUPTION_MINUTES = 15;
const ACTIONABLE_CONTEXT_KINDS = new Set(["do_task", "gym", "review_note"]);

type RecreationStatus = {
  name: string;
  open: boolean | null;
  closesAt?: string;
};

function selectedDate(): Date {
  try {
    const raw = profileSessionStorage().getItem(SELECTED_DATE_STORAGE_KEY);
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

function contextualIcon(suggestion: ContextualSuggestion, size: number) {
  if (suggestion.kind === "gym") return <Dumbbell aria-hidden="true" size={size} />;
  if (suggestion.kind === "review_note") return <FileText aria-hidden="true" size={size} />;
  return <ListTodo aria-hidden="true" size={size} />;
}

function openRecommendedGymRoutine(routineName: string) {
  window.history.replaceState(null, "", "#gym");
  window.dispatchEvent(new CustomEvent<AppView>(LIFEOS_CORE_NAVIGATE_EVENT, { detail: "utd" }));
  let attempts = 0;
  const tryStart = () => {
    if (document.querySelector('section[aria-label="Active workout"]')) return;
    const gym = document.querySelector<HTMLElement>('section[aria-label="Gym"]');
    if (gym) {
      const routineButton = [...gym.querySelectorAll<HTMLButtonElement>("button")].find((button) => {
        const title = button.querySelector("strong")?.textContent?.trim();
        return title === routineName && /exercises/i.test(button.textContent ?? "");
      });
      if (routineButton) {
        routineButton.click();
        return;
      }
    }
    attempts += 1;
    if (attempts < 12) window.setTimeout(tryStart, 50);
  };
  window.requestAnimationFrame(tryStart);
}

function openCampusGym() {
  window.history.replaceState(null, "", "#gym");
  window.dispatchEvent(new CustomEvent<AppView>(LIFEOS_CORE_NAVIGATE_EVENT, { detail: "utd" }));
}

function runContextualSuggestion(suggestion: ContextualSuggestion) {
  if (suggestion.kind === "gym") {
    openRecommendedGymRoutine(suggestion.title);
    return;
  }
  if (suggestion.kind === "review_note") {
    window.dispatchEvent(new Event("lifeos:open-notes"));
    return;
  }
  const taskId = suggestion.entityId;
  if (!taskId) return;
  const task = document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(taskId)}"]`);
  if (task) task.scrollIntoView({ behavior: "smooth", block: "center" });
}

export function ProactiveWhatNowSurface() {
  const store = useLifeOSStore();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [clock, setClock] = useState(() => new Date());
  const [selectionVersion, setSelectionVersion] = useState(0);
  const [interruptionProposal, setInterruptionProposal] = useState<LifeChangeProposal | null>(null);
  const [interruptionLabel, setInterruptionLabel] = useState<string | null>(null);
  const [interruptionPending, setInterruptionPending] = useState(false);
  const [interruptionError, setInterruptionError] = useState<string | null>(null);
  const [notes, setNotes] = useState<LifeNote[]>([]);
  const [gymVersion, setGymVersion] = useState(0);
  const [recreation, setRecreation] = useState<RecreationStatus[]>([]);
  const [preferences] = useState(() => {
    if (typeof window === "undefined") return DEFAULT_PREFERENCES;
    return loadPreferences(profileLocalStorage());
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
    let cancelled = false;
    const refresh = async () => {
      try {
        const response = await fetch("/api/integrations/utd/campus-status", { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json() as { recreation?: RecreationStatus[] };
        if (!cancelled) setRecreation(Array.isArray(body.recreation) ? body.recreation : []);
      } catch {
        // Campus context is additive; Today stays useful when the live source is unavailable.
      }
    };
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refreshNotes = () => {
      void listNotes().then(({ notes: loaded }) => {
        if (!cancelled) setNotes(loaded);
      });
    };
    refreshNotes();
    const onNotes = () => refreshNotes();
    const onPersonalState: EventListener = (event) => {
      const detail = (event as CustomEvent<{ namespace?: string }>).detail;
      if (detail?.namespace === "gym") setGymVersion((value) => value + 1);
    };
    window.addEventListener("lifeos:open-notes", onNotes);
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onPersonalState);
    return () => {
      cancelled = true;
      window.removeEventListener("lifeos:open-notes", onNotes);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onPersonalState);
    };
  }, []);

  const chosenDate = useMemo(() => {
    void selectionVersion;
    return selectedDate();
  }, [selectionVersion]);
  const isToday = isSameLocalDay(chosenDate, clock);

  const contextualResult = useMemo(() => {
    void gymVersion;
    if (store.loading) return null;
    const nextContext = getNextContext(store.data, clock);
    const nextEvent = nextContext.kind === "next" && nextContext.start
      ? store.data.events.find((event) => event.title === nextContext.title && event.start === nextContext.start)
      : undefined;
    const noteMatch = relevantNoteForEvent(notes, nextEvent);
    const gym = recommendNextGymRoutine(loadGymState(), clock);
    return recommendNow({
      snapshot: store.data,
      now: clock,
      gym: gym ? {
        routineId: gym.routineId,
        routineName: gym.routineName,
        estimatedMinutes: gym.estimatedMinutes,
        ready: gym.ready,
        reason: gym.reason,
      } : null,
      note: noteMatch ? {
        noteId: noteMatch.note.id,
        title: noteMatch.note.title,
        relevance: noteMatch.relevance,
        reason: noteMatch.reason,
      } : null,
    });
  }, [clock, gymVersion, notes, store.data, store.loading]);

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
  const currentSession = sessionId
    ? store.data.workSessions.find((session) => session.id === sessionId)
    : undefined;
  const isInProgress = nowResult.kind === "in_progress_session";
  const isPlannedSession = nowResult.kind === "planned_session"
    || (nowResult.kind === "next_item" && nowResult.itemType === "workSession");
  const nextStart = nextContext.kind === "next" && nextContext.start ? new Date(nextContext.start) : null;
  const title = nowResult.kind === "open"
    ? nextStart
      ? `Open until ${formatTime(nextStart, preferences.timeFormat)}`
      : "No current item"
    : nowResult.title;
  const timeLine = nowResult.kind === "open"
    ? nextContext.kind === "next" && nextContext.minutesUntilStart !== undefined
      ? `${nextContext.minutesUntilStart} min open`
      : nowResult.message
    : `${formatTime(new Date(nowResult.start), preferences.timeFormat)} to ${formatTime(new Date(nowResult.end), preferences.timeFormat)}`;
  const contextualSuggestions = contextualResult
    ? [contextualResult.primary, ...contextualResult.alternatives]
      .filter((suggestion) => ACTIONABLE_CONTEXT_KINDS.has(suggestion.kind))
      .slice(0, 3)
    : [];
  const contextualPrimary = contextualSuggestions[0];
  const rcw = recreation.find((facility) => /rec\s*center\s*west/i.test(facility.name));
  const campusGapAvailable = nowResult.kind === "open"
    && rcw?.open === true
    && (gap ? gap.usableMinutes >= 30 : nextContext.kind !== "next");
  const hasPlannableWork = store.data.tasks.some((task) => !task.completed)
    || store.data.events.length > 0
    || store.data.workSessions.length > 0;
  const showNowActions = nowResult.kind !== "open"
    || nextContext.kind === "next"
    || hasPlannableWork;

  function runCommittedAction(label: string) {
    if (!sessionId) return;
    if (clickCommittedAction(sessionId, label)) {
      window.setTimeout(() => void store.refresh(), 350);
    }
  }

  async function previewInterruption(kind: "late" | "more_time") {
    if (interruptionPending) return;
    setInterruptionPending(true);
    setInterruptionError(null);
    setInterruptionProposal(null);
    const nowPlus = clock.getTime() + INTERRUPTION_MINUTES * 60_000;
    const plannedEnd = currentSession ? Date.parse(currentSession.plannedEnd) : Number.NaN;
    const notBeforeMs = kind === "more_time" && Number.isFinite(plannedEnd)
      ? Math.max(nowPlus, plannedEnd + INTERRUPTION_MINUTES * 60_000)
      : nowPlus;
    const label = kind === "late"
      ? `Running ${INTERRUPTION_MINUTES} minutes late`
      : `Need ${INTERRUPTION_MINUTES} more minutes`;
    try {
      const proposal = await store.proposeReplan(
        chosenDate,
        preferences,
        new Date(notBeforeMs).toISOString(),
      );
      setInterruptionProposal(proposal);
      setInterruptionLabel(label);
    } catch (error) {
      setInterruptionError(error instanceof Error ? error.message : "LifeOS could not preview that replan.");
    } finally {
      setInterruptionPending(false);
    }
  }

  async function applyInterruptionReplan() {
    if (!interruptionProposal || interruptionProposal.status !== "ready_for_review" || interruptionPending) return;
    setInterruptionPending(true);
    setInterruptionError(null);
    try {
      await store.applyLifeChangeProposal(interruptionProposal.id);
      setInterruptionProposal(null);
      setInterruptionLabel(null);
    } catch (error) {
      setInterruptionError(error instanceof Error ? error.message : "LifeOS could not apply that replan.");
    } finally {
      setInterruptionPending(false);
    }
  }

  const previewBlocks = interruptionProposal?.preview?.schedule.blocks ?? [];

  return createPortal(
    <section className={styles.card} aria-labelledby="proactive-what-now-title">
      <div className={styles.main}>
        <div className={styles.kicker}>
          <Clock3 aria-hidden="true" size={15} />
          <span>Now</span>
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

        {campusGapAvailable && (
          <button type="button" className={styles.campusNudge} onClick={openCampusGym}>
            <Dumbbell aria-hidden="true" size={16} />
            <span><strong>RCW fits this opening</strong><small>{rcw?.closesAt ? `Open until ${rcw.closesAt}` : "Open now"} · Review a workout before committing.</small></span>
          </button>
        )}

        {contextualPrimary && (
          <div className={styles.mobileRecommendation} aria-label="Best use of your time">
            <button type="button" className={styles.mobileRecommendationPrimary} onClick={() => runContextualSuggestion(contextualPrimary)}>
              <span className={styles.mobileRecommendationIcon}>{contextualIcon(contextualPrimary, 16)}</span>
              <span className={styles.mobileRecommendationCopy}>
                <small>Suggestion</small>
                <strong>{contextualPrimary.title}</strong>
                <span>{contextualPrimary.detail}</span>
              </span>
              {contextualResult?.freeMinutes !== null && contextualResult?.freeMinutes !== undefined && (
                <em>{contextualResult.freeMinutes} min</em>
              )}
            </button>
            {contextualSuggestions.length > 1 && (
              <details className={styles.mobileRecommendationMore}>
                <summary aria-label="More suggestions"><MoreHorizontal aria-hidden="true" size={17} /></summary>
                <div>
                  {contextualSuggestions.slice(1).map((suggestion) => (
                    <button key={suggestion.id} type="button" onClick={(event) => {
                      event.currentTarget.closest("details")?.removeAttribute("open");
                      runContextualSuggestion(suggestion);
                    }}>
                      {contextualIcon(suggestion, 14)}
                      <span>{suggestion.title}</span>
                    </button>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </div>

      {showNowActions && (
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
        {(nowResult.kind !== "open" || nextContext.kind === "next") && (
          <button type="button" disabled={interruptionPending} onClick={() => void previewInterruption("late")}>
            <AlertCircle aria-hidden="true" size={15} />15 min late
          </button>
        )}
        {isInProgress && currentSession && (
          <button type="button" disabled={interruptionPending} onClick={() => void previewInterruption("more_time")}>
            <Hourglass aria-hidden="true" size={15} />+15 min
          </button>
        )}
        <button type="button" onClick={() => clickPlanMyDay()}>
          <Sparkles aria-hidden="true" size={15} />Replan
        </button>
        </div>
      )}

      {showNowActions && (
        <div className={styles.phoneActions} aria-label="Now actions">
        {isInProgress && sessionId && (
          <button type="button" className={styles.phonePrimaryAction} onClick={() => runCommittedAction("complete")}>
            <Check aria-hidden="true" size={16} />Done
          </button>
        )}
        {isPlannedSession && sessionId && (
          <button type="button" className={styles.phonePrimaryAction} onClick={() => runCommittedAction("start")}>
            <Play aria-hidden="true" size={16} />Start
          </button>
        )}
        <details className={styles.phoneMoreActions}>
          <summary aria-label="More Now actions"><MoreHorizontal aria-hidden="true" size={18} /><span>More</span></summary>
          <div className={styles.phoneActionMenu}>
            {isPlannedSession && sessionId && (
              <>
                <button type="button" onClick={(event) => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  runCommittedAction("move");
                }}><CalendarClock aria-hidden="true" size={15} />Move</button>
                <button type="button" onClick={(event) => {
                  event.currentTarget.closest("details")?.removeAttribute("open");
                  runCommittedAction("skip");
                }}><SkipForward aria-hidden="true" size={15} />Skip</button>
              </>
            )}
            {(nowResult.kind !== "open" || nextContext.kind === "next") && (
              <button type="button" disabled={interruptionPending} onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                void previewInterruption("late");
              }}><AlertCircle aria-hidden="true" size={15} />15 min late</button>
            )}
            {isInProgress && currentSession && (
              <button type="button" disabled={interruptionPending} onClick={(event) => {
                event.currentTarget.closest("details")?.removeAttribute("open");
                void previewInterruption("more_time");
              }}><Hourglass aria-hidden="true" size={15} />+15 min</button>
            )}
            <button type="button" onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              clickPlanMyDay();
            }}><Sparkles aria-hidden="true" size={15} />Replan</button>
          </div>
        </details>
        </div>
      )}

      {(interruptionProposal || interruptionError) && (
        <div className={styles.replanReview} role="region" aria-label="Interruption replan preview">
          <div className={styles.replanHeading}>
            <div>
              <span>Preview only</span>
              <strong>{interruptionLabel ?? "Interruption replan"}</strong>
            </div>
            <p>Nothing changes until you apply this preview.</p>
          </div>
          {interruptionError && <p className={styles.replanError} role="alert">{interruptionError}</p>}
          {interruptionProposal && (
            <>
              <div className={styles.replanBlocks}>
                {previewBlocks.length === 0 ? (
                  <p>No flexible blocks need a new time after this interruption.</p>
                ) : previewBlocks.slice(0, 4).map((block) => {
                  const task = block.taskId ? store.data.tasks.find((item) => item.id === block.taskId) : undefined;
                  const routine = block.entityType === "routine"
                    ? store.data.routines.find((item) => item.id === block.entityId)
                    : undefined;
                  return (
                    <div key={block.id}>
                      <strong>{task?.title ?? routine?.title ?? "Planned block"}</strong>
                      <span>{formatTime(new Date(block.start), preferences.timeFormat)} to {formatTime(new Date(block.end), preferences.timeFormat)}</span>
                    </div>
                  );
                })}
                {previewBlocks.length > 4 && <small>+{previewBlocks.length - 4} more planned blocks</small>}
              </div>
              <div className={styles.replanActions}>
                <button type="button" disabled={interruptionPending} onClick={() => {
                  setInterruptionProposal(null);
                  setInterruptionLabel(null);
                  setInterruptionError(null);
                }}>Cancel</button>
                {interruptionProposal.status === "ready_for_review" && (
                  <button type="button" className={styles.apply} disabled={interruptionPending} onClick={() => void applyInterruptionReplan()}>
                    {interruptionPending ? "Applying…" : "Apply replan"}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>,
    host,
  );
}
