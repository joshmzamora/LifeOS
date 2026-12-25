"use client";

import type { Task } from "@lifeos/core";
import { Check, Trash2 } from "lucide-react";
import {
  CHORE_FREQUENCIES as FREQUENCIES,
  CHORE_PROFILES as PROFILES,
  assigneeLabel,
  choreMeta,
  dueText,
  frequencyLabel,
  isChoreDueNow as isDueNow,
  isChoreOverdue as isOverdue,
  sortChores,
  type ChoreAssignee,
  type ChoreFrequency,
  type ChoreMeta,
  type ChoreScope,
} from "@/lib/todos/chore-model";
import { TouchClick } from "@/components/touch-click";
import { choreBoardStyles as styles } from "@/components/lifeos-style-classes";

interface ChoreSectionsProps {
  personalChores: Task[];
  sharedChores: Task[];
  busyIds: readonly string[];
  editingId: string | null;
  onToggle(task: Task): Promise<void>;
  onOpenTask(id: string): void;
  onEditingChange(id: string | null): void;
  onReplace(task: Task, patch: Partial<Pick<ChoreMeta, "scope" | "frequency" | "assignee">>): Promise<void>;
  onDelete(task: Task): void;
}

function ChoreRow({
  task,
  busyIds,
  editingId,
  onToggle,
  onOpenTask,
  onEditingChange,
  onReplace,
  onDelete,
}: Omit<ChoreSectionsProps, "personalChores" | "sharedChores"> & { task: Task }) {
  const meta = choreMeta(task);
  const editing = editingId === task.id;
  const busy = busyIds.includes(task.id);

  return (
    <li className={styles.chore} data-done={task.completed} data-due={isDueNow(task) || undefined} data-overdue={isOverdue(task) || undefined}>
      <button className={styles.check} type="button" disabled={busy} onClick={() => void onToggle(task)} aria-label={task.completed ? `Restore ${task.title}` : `Complete ${task.title}`}>
        <Check aria-hidden="true" size={13} strokeWidth={3} />
        {!busy && <TouchClick />}
      </button>

      <div className={styles.choreBody}>
        <button className={styles.titleButton} type="button" onClick={() => onOpenTask(task.id)}>{task.title}</button>
        <div className={styles.metaRow}>
          <span className={styles.assigneeChip} data-unassigned={meta.assignee === "unassigned" || undefined}>{assigneeLabel(meta.assignee)}</span>
          <span className={styles.metaLine}>{frequencyLabel(meta.frequency)}</span>
          <span className={styles.dueLabel}>{dueText(task)}</span>
          {!task.completed && (
            <button className={styles.editDetails} type="button" onClick={() => onEditingChange(editing ? null : task.id)}>
              {editing ? "Done" : "Adjust"}
            </button>
          )}
        </div>

        {!task.completed && editing && (
          <div className={styles.rowControls}>
            <label>
              <span>Assigned</span>
              <select value={meta.assignee} disabled={busy} onChange={(event) => void onReplace(task, { assignee: event.target.value as ChoreAssignee })}>
                <option value="unassigned">Unassigned</option>
                {PROFILES.map((profile) => <option value={profile.id} key={profile.id}>{profile.label}</option>)}
              </select>
            </label>
            <label>
              <span>Repeat</span>
              <select value={meta.frequency} disabled={busy} onChange={(event) => void onReplace(task, { frequency: event.target.value as ChoreFrequency })}>
                {FREQUENCIES.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}
              </select>
            </label>
            <label>
              <span>Type</span>
              <select value={meta.scope} disabled={busy} onChange={(event) => void onReplace(task, { scope: event.target.value as ChoreScope })}>
                <option value="personal">Personal</option>
                <option value="shared">To share later</option>
              </select>
            </label>
          </div>
        )}
      </div>

      <button className={styles.delete} type="button" disabled={busy} onClick={() => onDelete(task)} aria-label={`Delete ${task.title}`}>
        <Trash2 aria-hidden="true" size={15} />
      </button>
    </li>
  );
}

function ChoreSection({
  title,
  empty,
  items,
  ...props
}: Omit<ChoreSectionsProps, "personalChores" | "sharedChores"> & { title: string; empty: string; items: Task[] }) {
  const sorted = sortChores(items);
  const open = sorted.filter((task) => !task.completed);
  const completed = sorted.filter((task) => task.completed);

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeading}><h3>{title}</h3><span>{open.length} open</span></div>
      {open.length > 0 ? (
        <ul className={styles.list}>{open.map((task) => <ChoreRow key={task.id} task={task} {...props} />)}</ul>
      ) : (
        <p className={`${styles.empty} lifeos-empty`}>{empty}</p>
      )}
      {completed.length > 0 && (
        <details className={styles.completed}>
          <summary>Completed <span>{completed.length}</span></summary>
          <ul className={styles.list}>{completed.map((task) => <ChoreRow key={task.id} task={task} {...props} />)}</ul>
        </details>
      )}
    </section>
  );
}

export function ChoreSections({ personalChores, sharedChores, ...props }: ChoreSectionsProps) {
  return (
    <div className={styles.sectionGrid}>
      <ChoreSection title="Personal" empty="No personal chores yet." items={personalChores} {...props} />
      <ChoreSection title="To share later" empty="No chores to share later." items={sharedChores} {...props} />
    </div>
  );
}
