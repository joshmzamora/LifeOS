"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import type { Task } from "@lifeos/core";
import { CalendarRange, ListChecks, UsersRound, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CalendarProfileCompare } from "@/components/calendar-profile-compare";
import { ChoreBoard } from "@/components/chore-board";
import { MobileCalendarProfileCompare } from "@/components/mobile-calendar-profile-compare";
import { isInstalledPwa } from "@/lib/calendar-compare-layout";
import { useLifeOSStore, type NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { loadPreferences } from "@/lib/preferences/preferences";
import styles from "./roommates-view.module.css";

type RoommatesTab = "chores" | "compare";
const TAB_STORAGE_KEY = "lifeos.roommates.tab.v1";

function readTab(): RoommatesTab {
  if (typeof window === "undefined") return "chores";
  if (isInstalledPwa()) return "compare";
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

export function RoommatesView() {
  const store = useLifeOSStore();
  const [installedPwa] = useState(isInstalledPwa);
  const [tab, setTab] = useState<RoommatesTab>(readTab);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [savingTitle, setSavingTitle] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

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

  return (
    <div className={styles.view} data-roommates-view="true">
      <header className={styles.header}>
        <span>Shared living</span>
        <h1>Roommates</h1>
        <p>Keep the suite organized and find time together.</p>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="Roommates sections">
        {(installedPwa ? ["compare", "chores"] as const : ["chores", "compare"] as const).map((section) => (
          <button key={section} type="button" role="tab" aria-selected={tab === section} data-active={tab === section} onClick={() => chooseTab(section)}>
            {section === "compare" ? <CalendarRange aria-hidden="true" size={16} /> : <ListChecks aria-hidden="true" size={16} />}
            {section === "compare" ? "Compare Calendar" : "Chores"}
          </button>
        ))}
      </div>

      {message ? <p className={styles.message} role="status">{message}</p> : null}

      {tab === "chores" ? (
        <main className={styles.content} role="tabpanel">
          <ChoreBoard
            tasks={store.data.tasks}
            onCreateTask={createTask}
            onToggleTask={async (id) => { await store.toggleTask(id); }}
            onUpdateTask={updateTask}
            onEditTask={editTask}
            onDeleteTask={async (id) => { await store.deleteTask(id); }}
          />
        </main>
      ) : (
        <main className={styles.compare} role="tabpanel">
          <div className={styles.compareIcon}><UsersRound aria-hidden="true" size={24} /></div>
          <div>
            <h2>Compare calendars</h2>
            <p>See Josh, Joel, and Arav side by side and find shared free time.</p>
          </div>
          <button type="button" onClick={openCompareCalendar}>Open Compare Calendar</button>
        </main>
      )}

      <div className={styles.compareHost} data-week-calendar="true" aria-hidden="true">
        <header><span className="roommates-compare-controls" /></header>
      </div>

      {editingTask ? (
        <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setEditingTask(null); }}>
          <section className={styles.editor} role="dialog" aria-modal="true" aria-label="Edit chore name">
            <header><div><span>Chore</span><h2>Edit name</h2></div><button type="button" aria-label="Close" onClick={() => setEditingTask(null)}><X aria-hidden="true" size={18} /></button></header>
            <input autoFocus value={editingTitle} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void saveTaskTitle(); }} aria-label="Chore name" />
            <button className={styles.save} type="button" disabled={!editingTitle.trim() || savingTitle} onClick={() => void saveTaskTitle()}>{savingTitle ? "Saving…" : "Save"}</button>
          </section>
        </div>
      ) : null}

      <CalendarProfileCompare />
      <MobileCalendarProfileCompare />
    </div>
  );
}
