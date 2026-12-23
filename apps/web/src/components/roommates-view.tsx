"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import type { Task } from "@lifeos/core";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChoreBoard } from "@/components/chore-board";
import { SimpleChores } from "@/components/simple-chores";
import { SuiteChoresBoard } from "@/components/suite-chores-board";
import { useLifeOSStore, type NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { loadPreferences } from "@/lib/preferences/preferences";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";
import { isChore } from "@/lib/todos/chore-model";
import { toggleChoreTask } from "@/lib/todos/finish-chore";
import { roommatesViewStyles as styles } from "@/components/lifeos-style-classes";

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
  const { choresLayout } = usePreferences();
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

  async function createTask(input: NewTaskInput): Promise<void> {
    const proposal = await store.proposeTask(input, "capture", new Date(), loadPreferences(profileLocalStorage()));
    if (proposal.status !== "ready_for_review") {
      throw new Error(proposal.clarifications[0]?.question ?? "Pod needs one more detail before adding that chore.");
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
      throw new Error(proposal.clarifications[0]?.question ?? "Pod needs one more detail before updating that chore.");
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
        throw new Error(proposal.clarifications[0]?.question ?? "Pod needs one more detail before updating that chore.");
      }
      await store.applyLifeChangeProposal(proposal.id);
      setEditingTask(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That chore could not be updated.");
    } finally {
      setSavingTitle(false);
    }
  }

  const togglePrivate = (task: Task) => toggleChoreTask(task, store.data.tasks.filter(isChore), {
    toggle: async (id) => { await store.toggleTask(id); }, create: createTask,
    remove: async (id) => { await store.deleteTask(id); },
  });
  const deletePrivate = async (id: string) => { await store.deleteTask(id); };

  if (choresLayout === "simple") {
    return (
      <div className={styles.view} data-roommates-view="true">
        <header className={styles.header}><h1 className="lifeos-page-title">Chores</h1></header>
        <SimpleChores privateTasks={store.data.tasks} onTogglePrivate={togglePrivate} onDeletePrivate={deletePrivate} onCreatePrivate={createTask} onUpdatePrivate={updateTask} />
      </div>
    );
  }

  return (
    <div className={styles.view} data-roommates-view="true">
      <header className={styles.header}>
        <div className="lifeos-secondary-heading">
          <h1 className="lifeos-page-title">Chores</h1>
        </div>
      </header>

      {message ? <p className={styles.message} role="status">{message}</p> : null}

        <section className={styles.content}>
          <SuiteChoresBoard />
          <SimpleChores show="added" privateTasks={store.data.tasks} onTogglePrivate={togglePrivate} onDeletePrivate={deletePrivate} />
          {store.loading && store.data.tasks.length === 0 ? (
            <div className="suite-skeleton" role="status" aria-label="Loading chores"><span /><span /><span /></div>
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
              onDeleteTask={deletePrivate}
            />
          )}
        </section>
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

    </div>
  );
}
