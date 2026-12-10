"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import type { Task } from "@lifeos/core";
import { CalendarRange, ChevronLeft, ListChecks, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { CalendarProfileCompare } from "@/components/calendar-profile-compare";
import { ChoreBoard } from "@/components/chore-board";
import { SuiteChoresBoard } from "@/components/suite-chores-board";
import { MobileCalendarProfileCompare } from "@/components/mobile-calendar-profile-compare";
import { useLifeOSStore, type NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { loadPreferences } from "@/lib/preferences/preferences";
import { roommatesViewStyles as styles } from "@/components/lifeos-style-classes";

type RoommatesTab = "chores" | "compare";
const TAB_STORAGE_KEY = "lifeos.roommates.tab.v1";

function readTab(): RoommatesTab {
  if (typeof window === "undefined") return "chores";
  try {
    return profileSessionStorage().getItem(TAB_STORAGE_KEY) === "compare" ? "compare" : "chores";
  } catch {
    return "chores";
  }
}

function openCompareCalendar(): void {
  window.dispatchEvent(new Event("lifeos:open-calendar-profile-compare"));
}

function taskUpdateInput(task: Task, title: string): NewTaskInput {
  return {
    title,
    due: task.due,
    estimatedMinutes: task.estimatedMinutes,
    priority: task.priority,
    schedulingType: task.schedulingType,
    notes: task.notes,
  };
}

export function RoommatesView({ onBack, basic = false }: { onBack?: () => void; basic?: boolean } = {}) {
  const store = useLifeOSStore();
  const [tab, setTab] = useState<RoommatesTab>(() => (basic ? "chores" : readTab()));
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const editorRef = useRef<HTMLElement>(null);
  const editorOpener = useRef<HTMLElement | null>(null);
  const savingTitleRef = useRef(false);
  useEffect(() => { savingTitleRef.current = savingTitle; }, [savingTitle]);

  useEffect(() => {
    if (!editingTask) return;
    const opener = editorOpener.current;
    const handleKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!savingTitleRef.current) setEditingTask(null);
        return;
      }
      if (event.key !== "Tab" || !editorRef.current) return;
      const buttons = Array.from(editorRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'));
      if (!buttons.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && (document.activeElement === first || !editorRef.current.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !editorRef.current.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeys, true);
    return () => {
      document.removeEventListener("keydown", handleKeys, true);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [editingTask]);

  useEffect(() => {
    if (!basic || tab === "chores") return;
    const frame = window.requestAnimationFrame(() => setTab("chores"));
    return () => window.cancelAnimationFrame(frame);
  }, [basic, tab]);

  useEffect(() => {
    try { profileSessionStorage().setItem(TAB_STORAGE_KEY, tab); } catch { /* Optional view memory. */ }
    if (tab !== "compare") return;
    const frame = window.requestAnimationFrame(openCompareCalendar);
    return () => window.cancelAnimationFrame(frame);
  }, [tab]);

  async function createTask(input: NewTaskInput): Promise<void> {
    const proposal = await store.proposeTask(input, "capture", new Date(), loadPreferences(profileLocalStorage()));
    if (proposal.status !== "ready_for_review") {
      throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before adding that chore.");
    }
    await store.applyLifeChangeProposal(proposal.id);
  }

  function editTask(id: string): void {
    const task = store.data.tasks.find((item) => item.id === id);
    if (!task) return;
    editorOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setMessage(null);
    setEditingTask(task);
    setEditingTitle(task.title);
  }

  async function updateTask(id: string, input: NewTaskInput): Promise<void> {
    const proposal = await store.proposeTaskUpdate(id, input);
    if (proposal.status !== "ready_for_review") {
      throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before updating that chore.");
    }
    await store.applyLifeChangeProposal(proposal.id);
  }

  async function saveTaskTitle(): Promise<void> {
    if (!editingTask || !editingTitle.trim() || savingTitle) return;
    setSavingTitle(true);
    setMessage(null);
    try {
      const proposal = await store.proposeTaskUpdate(editingTask.id, taskUpdateInput(editingTask, editingTitle.trim()));
      if (proposal.status !== "ready_for_review") {
        throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before updating that chore.");
      }
      await store.applyLifeChangeProposal(proposal.id);
      setEditingTask(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That chore could not be updated.");
    } finally {
      setSavingTitle(false);
    }
  }

  function chooseTab(next: RoommatesTab): void {
    if (next === "compare" && tab === "compare") openCompareCalendar();
    setTab(next);
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const next = event.key === "Home" ? "chores" : event.key === "End" ? "compare"
      : event.key === "ArrowRight" ? (tab === "chores" ? "compare" : "chores")
      : (tab === "compare" ? "chores" : "compare");
    event.preventDefault();
    chooseTab(next);
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-roommates-tab="${next}"]`)?.focus();
  }

  return (
    <div className={styles.view} data-roommates-view="true">
      <header className={styles.header}>
        <div className="lifeos-secondary-heading">
          {onBack && !basic && <button className="lifeos-back-link" type="button" onClick={onBack}><ChevronLeft size={17} aria-hidden="true" /> More</button>}
          <h1 className="lifeos-page-title">{basic ? "Chores" : "Roommates"}</h1>
        </div>
      </header>

      {!basic && <div className={`${styles.tabs} lifeos-segmented`} role="tablist" aria-label="Roommates sections" onKeyDown={handleTabKeyDown}>
        {(["chores", "compare"] as const).map((section) => (
          <button key={section} type="button" role="tab" tabIndex={tab === section ? 0 : -1} aria-selected={tab === section} data-roommates-tab={section} data-active={tab === section} onClick={() => chooseTab(section)}>
            {section === "compare" ? <CalendarRange aria-hidden="true" size={16} /> : <ListChecks aria-hidden="true" size={16} />}
            {section === "compare" ? "Calendars" : "Chores"}
          </button>
        ))}
      </div>}

      {message ? <p className={styles.message} role="status">{message}</p> : null}

      {tab === "chores" ? (
        <section className={styles.content} role="tabpanel">
          <SuiteChoresBoard />
          {store.loading && store.data.tasks.length === 0 ? (
            <p className="lifeos-load-state" role="status">Loading chores…</p>
          ) : store.error && store.data.tasks.length === 0 ? (
            <div className="lifeos-load-state" role="alert">
              <p>Chores couldn’t load. Try reconnecting.</p>
              <button type="button" className="lifeos-action" onClick={() => void store.refresh()}>Try again</button>
            </div>
          ) : (
            <ChoreBoard
              tasks={store.data.tasks}
              onCreateTask={createTask}
              onToggleTask={async (id) => { await store.toggleTask(id); }}
              onUpdateTask={updateTask}
              onEditTask={editTask}
              onDeleteTask={async (id) => { await store.deleteTask(id); }}
            />
          )}
        </section>
      ) : (
        <section className={`lifeos-panel ${styles.compare}`} role="tabpanel">
          <div className={styles.compareIcon}><UsersRound aria-hidden="true" size={24} /></div>
          <div>
            <h2>Compare calendars</h2>
            <p>This opens automatically when you choose Calendars. If you closed it, reopen the comparison here.</p>
          </div>
          <button className="lifeos-action" type="button" onClick={openCompareCalendar}>Reopen Compare Calendar</button>
        </section>
      )}

      {editingTask ? (
        <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target && !savingTitle) setEditingTask(null); }}>
          <section ref={editorRef} className={`lifeos-panel ${styles.editor}`} role="dialog" aria-modal="true" aria-label="Edit chore name">
            <header><div><span>Chore</span><h2>Edit name</h2></div><button type="button" aria-label="Close" disabled={savingTitle} onClick={() => setEditingTask(null)}><X aria-hidden="true" size={18} /></button></header>
            <input className="lifeos-field" autoFocus value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void saveTaskTitle(); }} aria-label="Chore name" />
            {message && <p className={styles.message} role="alert">{message}</p>}
            <button className={`lifeos-action ${styles.save}`} type="button" disabled={!editingTitle.trim() || savingTitle} onClick={() => void saveTaskTitle()}>{savingTitle ? "Saving…" : "Save"}</button>
          </section>
        </div>
      ) : null}

      {!basic && <CalendarProfileCompare />}
      {!basic && <MobileCalendarProfileCompare />}
    </div>
  );
}
