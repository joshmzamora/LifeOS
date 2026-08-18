"use client";

import { Dumbbell, FileText, ListTodo, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { loadGymState } from "@/lib/gym/gym-model";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { LifeNote } from "@/lib/notes/note-model";
import { listNotes } from "@/lib/notes/notes-repository";
import { getNextContext } from "@/lib/planning/next-context";
import { recommendNow, type ContextualSuggestion } from "@/lib/planning/contextual-now";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/components/workspace-personal-state-sync";
import styles from "./contextual-today-companion.module.css";

const ACTIONABLE_KINDS = new Set(["do_task", "gym", "review_note"]);

function relevantNote(notes: LifeNote[], eventId?: string) {
  if (!eventId) return null;
  const note = notes
    .filter((item) => item.links.some((link) => link.kind === "event" && link.id === eventId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  if (!note) return null;
  return {
    noteId: note.id,
    title: note.title,
    relevance: 0.95,
    reason: "Relevant to your next class or event",
  };
}

function iconFor(suggestion: ContextualSuggestion, size: number) {
  if (suggestion.kind === "gym") return <Dumbbell aria-hidden="true" size={size} />;
  if (suggestion.kind === "review_note") return <FileText aria-hidden="true" size={size} />;
  return <ListTodo aria-hidden="true" size={size} />;
}

function openRecommendedGymRoutine(routineName: string) {
  window.dispatchEvent(new Event("lifeos:open-gym"));
  let attempts = 0;
  const tryStart = () => {
    // Never replace a workout that is already in progress.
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

function runSuggestion(suggestion: ContextualSuggestion) {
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

export function ContextualTodayCompanion() {
  const store = useLifeOSStore();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [todayVisible, setTodayVisible] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const [notes, setNotes] = useState<LifeNote[]>([]);
  const [gymVersion, setGymVersion] = useState(0);

  useEffect(() => {
    let inserted: HTMLElement | null = null;
    let frame = 0;
    const sync = () => {
      frame = 0;
      const proactive = document.querySelector<HTMLElement>("[data-lifeos-proactive-what-now-host]");
      setTodayVisible(document.documentElement.dataset.lifeosProactiveWhatNowToday === "true");
      if (!proactive) {
        setHost(null);
        return;
      }
      if (!inserted || !inserted.isConnected) {
        inserted = document.createElement("div");
        inserted.dataset.lifeosContextualTodayHost = "true";
        proactive.insertAdjacentElement("afterend", inserted);
      }
      setHost(inserted);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-lifeos-proactive-what-now-today"],
    });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
      inserted?.remove();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refreshNotes = () => {
      void listNotes().then(({ notes: loaded }) => {
        if (!cancelled) setNotes(loaded);
      });
    };
    refreshNotes();
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    const onNotes = () => refreshNotes();
    const onPersonalState: EventListener = (event) => {
      const detail = (event as CustomEvent<{ namespace?: string }>).detail;
      if (detail?.namespace === "gym") setGymVersion((value) => value + 1);
    };
    window.addEventListener("lifeos:open-notes", onNotes);
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onPersonalState);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("lifeos:open-notes", onNotes);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onPersonalState);
    };
  }, []);

  const result = useMemo(() => {
    void gymVersion;
    if (store.loading) return null;
    const nextContext = getNextContext(store.data, clock);
    const nextEvent = nextContext.kind === "next" && nextContext.start
      ? store.data.events.find((event) => event.title === nextContext.title && event.start === nextContext.start)
      : undefined;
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
      note: relevantNote(notes, nextEvent?.id),
    });
  }, [clock, gymVersion, notes, store.data, store.loading]);

  if (!host || !todayVisible || !result) return null;
  const actionable = [result.primary, ...result.alternatives]
    .filter((suggestion) => ACTIONABLE_KINDS.has(suggestion.kind))
    .slice(0, 3);
  if (actionable.length === 0) return null;

  const primary = actionable[0];

  return createPortal(
    <section className={styles.root} aria-label="Contextual suggestions">
      <button type="button" className={styles.primary} onClick={() => runSuggestion(primary)}>
        <span className={styles.primaryIcon}>{iconFor(primary, 18)}</span>
        <span className={styles.copy}>
          <small><Sparkles aria-hidden="true" size={12} /> Best fit now</small>
          <strong>{primary.title}</strong>
          <span>{primary.detail}</span>
        </span>
        {result.freeMinutes !== null && <em>{result.freeMinutes} min</em>}
      </button>
      {actionable.length > 1 && (
        <div className={styles.alternatives} aria-label="Alternatives">
          {actionable.slice(1).map((suggestion) => (
            <button key={suggestion.id} type="button" onClick={() => runSuggestion(suggestion)}>
              {iconFor(suggestion, 14)}
              <span>{suggestion.title}</span>
            </button>
          ))}
        </div>
      )}
    </section>,
    host,
  );
}
