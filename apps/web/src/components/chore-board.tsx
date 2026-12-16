"use client";
import type { Task } from "@lifeos/core";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import { completeRecurringChore } from "@/lib/todos/complete-recurring-chore";
import {
  CHORE_FREQUENCIES as FREQUENCIES,
  CHORE_PROFILES as PROFILES,
  assigneeLabel,
  buildChoreNotes,
  choreMeta,
  choreTaskInput as taskInput,
  isChore,
  nextChoreDue as nextDue,
  type ChoreAssignee,
  type ChoreFrequency,
  type ChoreMeta,
  type ChoreScope,
  type ChoreView,
} from "@/lib/todos/chore-model";
import { useChoreView } from "@/lib/todos/use-chore-view";
import { ChoreSections } from "./chore-sections";
import { ConfirmActionSheet } from "./confirm-action-sheet";
import { choreBoardStyles as styles } from "@/components/lifeos-style-classes";

interface ChoreBoardProps {
  tasks: Task[];
  onCreateTask(input: NewTaskInput, completed?: boolean, silent?: boolean): Promise<void>;
  onToggleTask(id: string): Promise<void>;
  onUpdateTask(id: string, input: NewTaskInput): Promise<void>;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}


export function ChoreBoard({ tasks, onCreateTask, onToggleTask, onUpdateTask, onEditTask, onDeleteTask }: ChoreBoardProps) {
  const [draft, setDraft] = useState("");
  const [scope, setScope] = useState<ChoreScope>("shared");
  const [frequency, setFrequency] = useState<ChoreFrequency>("weekly");
  const [assignee, setAssignee] = useState<ChoreAssignee>("unassigned");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Task | null>(null);

  const chores = useMemo(() => tasks.filter(isChore), [tasks]);
  const { activeProfileId, view, changeView } = useChoreView();
  const visibleChores = useMemo(() => chores.filter((task) => {
    const meta = choreMeta(task);
    if (view === "all") return true;
    if (view === "mine") return meta.assignee === activeProfileId;
    return meta.assignee === view;
  }), [activeProfileId, chores, view]);
  const personalChores = useMemo(() => visibleChores.filter((task) => choreMeta(task).scope === "personal"), [visibleChores]);
  const sharedChores = useMemo(() => visibleChores.filter((task) => choreMeta(task).scope === "shared"), [visibleChores]);
  async function addChore() {
    const title = draft.trim();
    if (!title || busy) return;
    setBusy("add");
    setMessage(null);
    try {
      await onCreateTask({
        title,
        due: nextDue(frequency),
        priority: "normal",
        schedulingType: "flexible",
        notes: buildChoreNotes({ scope, frequency, assignee }),
      });
      // The default view is Mine, while new shared chores default to Unassigned.
      // Keep the new item visible even when its owner differs from the filter.
      if (view !== "all" && (view === "mine" ? assignee !== activeProfileId : view !== assignee)) {
        changeView("all");
      }
      setDraft("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That chore could not be added.");
    } finally {
      setBusy(null);
    }
  }

  async function replaceChore(task: Task, patch: Partial<Pick<ChoreMeta, "scope" | "frequency" | "assignee">>) {
    if (busy) return;
    const current = choreMeta(task);
    const nextMeta = { ...current, ...patch };
    const due = patch.frequency ? nextDue(nextMeta.frequency) : task.due;
    setBusy(task.id);
    setMessage(null);
    try {
      await onUpdateTask(task.id, taskInput(task, nextMeta, due));
      setEditingId(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not update that chore.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleChore(task: Task) {
    if (busy) return;
    const meta = choreMeta(task);
    setBusy(task.id);
    setMessage(null);
    try {
      if (task.completed) {
        await onToggleTask(task.id);
        return;
      }
      const current = new Date();
      const anchor = task.due ? new Date(task.due) : current;
      const from = Number.isFinite(anchor.getTime()) && anchor.getTime() > current.getTime() ? anchor : current;
      const due = nextDue(meta.frequency, from);
      // Restoring a chore leaves its next occurrence in place, so don't add that one again.
      const scheduled = chores.some((other) => {
        const next = choreMeta(other);
        return other.id !== task.id && !other.completed && other.title === task.title
          && Date.parse(other.due ?? "") === Date.parse(due)
          && next.scope === meta.scope && next.frequency === meta.frequency && next.assignee === meta.assignee;
      });
      await completeRecurringChore({
        complete: () => onToggleTask(task.id),
        createNext: async () => { if (!scheduled) await onCreateTask(taskInput(task, meta, due), false, true); },
        restore: () => onToggleTask(task.id),
      });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "LifeOS could not complete and roll this chore forward.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteChore() {
    if (busy || !pendingDelete) return;
    const task = pendingDelete;
    setBusy(task.id);
    setMessage(null);
    try {
      await onDeleteTask(task.id);
      setPendingDelete(null);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That chore could not be deleted.");
      setPendingDelete(null);
    } finally {
      setBusy(null);
    }
  }

  const currentProfileLabel = assigneeLabel(activeProfileId);
  const viewOptions: Array<{ id: ChoreView; label: string }> = [
    { id: "mine", label: `Mine (${currentProfileLabel})` },
    { id: "all", label: "Everyone" },
    ...PROFILES.map((profile) => ({ id: profile.id as ChoreView, label: profile.label })),
    { id: "unassigned", label: "Unassigned" },
  ];

  return (
    <div className={styles.board}>
      <div className={styles.topline}>
        <div><h2>Custom chores</h2><p>Finishing one schedules the next.</p></div>
      </div>

      {message && <p className={styles.message} role="status">{message}</p>}

      <nav className={`${styles.viewFilters} lifeos-filters`} aria-label="Filter chores by roommate">
        {viewOptions.map((option) => <button type="button" key={option.id} aria-pressed={view === option.id} data-active={view === option.id} onClick={() => changeView(option.id)}>{option.label}</button>)}
      </nav>

      <div className={styles.composer}>
        <input value={draft} enterKeyHint="done" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void addChore(); }} placeholder="Add a chore" aria-label="Chore name" />
        <button type="button" disabled={busy === "add" || !draft.trim()} onClick={() => void addChore()}><Plus size={15} aria-hidden="true" /> Add</button>
        <details className={styles.composerOptions}>
          <summary>Assignment and repeat</summary>
          <div>
            <select value={scope} onChange={(event) => {
              const nextScope = event.target.value as ChoreScope;
              setScope(nextScope);
              if (nextScope === "personal" && assignee === "unassigned") setAssignee(activeProfileId === "unassigned" ? "josh" : activeProfileId);
            }} aria-label="Chore type"><option value="personal">Personal</option><option value="shared">Shared</option></select>
            <select value={assignee} onChange={(event) => setAssignee(event.target.value as ChoreAssignee)} aria-label="Assignee">
              <option value="unassigned">Unassigned</option>
              {PROFILES.map((profile) => <option value={profile.id} key={profile.id}>{profile.label}</option>)}
            </select>
            <select value={frequency} onChange={(event) => setFrequency(event.target.value as ChoreFrequency)} aria-label="Repeat frequency">
              {FREQUENCIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
            </select>
          </div>
        </details>
      </div>

      <ChoreSections
        personalChores={personalChores}
        sharedChores={sharedChores}
        busyId={busy}
        editingId={editingId}
        onToggle={toggleChore}
        onOpenTask={onEditTask}
        onEditingChange={setEditingId}
        onReplace={replaceChore}
        onDelete={async task => { if (!busy) setPendingDelete(task); }}
      />
      <ConfirmActionSheet
        open={pendingDelete !== null}
        title="Delete chore?"
        message={pendingDelete ? `“${pendingDelete.title}” will be removed. This cannot be undone.` : ""}
        confirmLabel="Delete chore"
        destructive
        pending={Boolean(busy)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void deleteChore()}
      />
    </div>
  );
}
