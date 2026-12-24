"use client";
import type { Task } from "@lifeos/core";
import { Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import {
  CHORE_FREQUENCIES as FREQUENCIES,
  CHORE_PROFILES as PROFILES,
  assigneeLabel,
  buildChoreNotes,
  choreMeta,
  choreTaskInput as taskInput,
  isChore,
  firstChoreDue,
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
  onToggleTask(task: Task, done: boolean): Promise<void>;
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
  /** What is being saved or waiting its turn: chore IDs, or "add". */
  const [busy, setBusy] = useState<readonly string[]>([]);
  const saving = useRef<Promise<void>>(Promise.resolve());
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

  /** Changes wait their turn instead of being dropped while another one saves. False when it didn't work. */
  function run(key: string, action: () => Promise<void>, failure: string): Promise<boolean> {
    setMessage(null);
    setBusy((current) => [...current, key]);
    const result = saving.current.then(action).then(() => true, (error) => {
      setMessage(error instanceof Error ? error.message : failure);
      return false;
    });
    saving.current = result.then(() => setBusy((current) => current.filter((item) => item !== key)));
    return result;
  }

  async function addChore() {
    const title = draft.trim();
    if (!title || busy.includes("add")) return;
    const saved = await run("add", () => onCreateTask({
      title,
      due: firstChoreDue(),
      priority: "normal",
      schedulingType: "flexible",
      notes: buildChoreNotes({ scope, frequency, assignee }),
    }), "That chore could not be added.");
    if (!saved) return;
    // The default view is Mine, while new chores default to Unassigned.
    // Keep the new item visible even when its owner differs from the filter.
    if (view !== "all" && (view === "mine" ? assignee !== activeProfileId : view !== assignee)) {
      changeView("all");
    }
    // Keep a name typed while this one was saving.
    setDraft((current) => current === draft ? "" : current);
  }

  async function replaceChore(task: Task, patch: Partial<Pick<ChoreMeta, "scope" | "frequency" | "assignee">>) {
    const nextMeta = { ...choreMeta(task), ...patch };
    const due = patch.frequency ? nextDue(nextMeta.frequency) : task.due;
    const saved = await run(task.id, () => onUpdateTask(task.id, taskInput(task, nextMeta, due)), "Pod could not update that chore.");
    if (saved) setEditingId((current) => current === task.id ? null : current);
  }

  async function toggleChore(task: Task) {
    await run(task.id, () => onToggleTask(task, !task.completed), "Pod could not save that chore.");
  }

  async function deleteChore() {
    if (!pendingDelete || busy.includes(pendingDelete.id)) return;
    const task = pendingDelete;
    await run(task.id, () => onDeleteTask(task.id), "That chore could not be deleted.");
    setPendingDelete((current) => current === task ? null : current);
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
        <div><h2>Private chores</h2><p>Only you can see these, even ones with a roommate’s name. To share them, use the Simple layout. Finishing one schedules the next.</p></div>
      </div>

      {message && <p className={styles.message} role="status">{message}</p>}

      <nav className={`${styles.viewFilters} lifeos-filters`} aria-label="Filter chores by roommate">
        {viewOptions.map((option) => <button type="button" key={option.id} aria-pressed={view === option.id} data-active={view === option.id} onClick={() => changeView(option.id)}>{option.label}</button>)}
      </nav>

      <div className={styles.composer}>
        <input value={draft} enterKeyHint="done" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void addChore(); }} placeholder="Add a chore" aria-label="Chore name" />
        <button type="button" disabled={busy.includes("add") || !draft.trim()} onClick={() => void addChore()}><Plus size={15} aria-hidden="true" /> Add</button>
        <details className={styles.composerOptions}>
          <summary>Assignment and repeat</summary>
          <div>
            <select value={scope} onChange={(event) => {
              const nextScope = event.target.value as ChoreScope;
              setScope(nextScope);
              if (nextScope === "personal" && assignee === "unassigned") setAssignee(activeProfileId === "unassigned" ? "josh" : activeProfileId);
            }} aria-label="Chore type"><option value="personal">Personal</option><option value="shared">To share later</option></select>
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
        busyIds={busy}
        editingId={editingId}
        onToggle={toggleChore}
        onOpenTask={onEditTask}
        onEditingChange={setEditingId}
        onReplace={replaceChore}
        onDelete={setPendingDelete}
      />
      <ConfirmActionSheet
        open={pendingDelete !== null}
        title="Delete chore?"
        message={pendingDelete ? `“${pendingDelete.title}” will be removed. This cannot be undone.` : ""}
        confirmLabel="Delete chore"
        destructive
        pending={pendingDelete !== null && busy.includes(pendingDelete.id)}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void deleteChore()}
      />
    </div>
  );
}
