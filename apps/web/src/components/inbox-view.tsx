"use client";

import { taskEffortSummary, type Task, type WorkSession } from "@lifeos/core";
import { Inbox, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmActionSheet } from "./confirm-action-sheet";
import styles from "./item-management.module.css";

interface InboxViewProps {
  tasks: Task[];
  workSessions: WorkSession[];
  onAdd(): void;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}

interface TaskAttention {
  label: "Needs details" | "No deadline" | "Needs estimate" | "Needs time";
  detail: string;
}

function priorityRank(priority: Task["priority"]): number {
  return priority === "high" ? 2 : priority === "normal" ? 1 : 0;
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hr`;
}

function formatDue(value: string): string {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(value));
}

function attentionForTask(task: Task, sessions: WorkSession[]): TaskAttention | null {
  const hasEstimate = (task.estimatedMinutes ?? 0) > 0;
  if (!task.due && !hasEstimate) {
    return {
      label: "Needs details",
      detail: "Add a deadline and effort estimate so LifeOS knows when and how much time to protect.",
    };
  }
  if (!task.due) {
    return {
      label: "No deadline",
      detail: "Add a due date when this becomes time-sensitive, or leave it here as an open obligation.",
    };
  }
  if (!hasEstimate) {
    return {
      label: "Needs estimate",
      detail: "Add an effort estimate so LifeOS can split the work into useful sessions.",
    };
  }
  const remaining = taskEffortSummary(task, sessions).remainingUnscheduledMinutes;
  if (remaining > 0) {
    return {
      label: "Needs time",
      detail: `${formatMinutes(remaining)} still needs a place in your schedule.`,
    };
  }
  return null;
}

export function InboxView({
  tasks,
  workSessions,
  onAdd,
  onToggleTask,
  onEditTask,
  onDeleteTask,
}: InboxViewProps) {
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);
  const needsAttention = tasks
    .filter((task) => !task.completed)
    .map((task) => ({ task, attention: attentionForTask(task, workSessions) }))
    .filter((item): item is { task: Task; attention: TaskAttention } => item.attention !== null)
    .sort((a, b) => {
      const dueA = a.task.due ? Date.parse(a.task.due) : Number.POSITIVE_INFINITY;
      const dueB = b.task.due ? Date.parse(b.task.due) : Number.POSITIVE_INFINITY;
      if (dueA !== dueB) return dueA - dueB;
      return priorityRank(b.task.priority) - priorityRank(a.task.priority) || a.task.title.localeCompare(b.task.title);
    });

  async function confirmDelete() {
    if (!deleteTask || deleting) return;
    setDeleting(true);
    try {
      await onDeleteTask(deleteTask.id);
      setDeleteTask(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="view inbox-view">
      <header className="view-header">
        <div>
          <p className="eyebrow">Needs a decision</p>
          <h1>Inbox</h1>
        </div>
        <button className="add-button" type="button" onClick={onAdd}>
          <Plus aria-hidden="true" size={18} />
          <span>Add task</span>
        </button>
      </header>

      <p className="view-intro">
        Tasks stay here while LifeOS is missing a deadline, an effort estimate, or enough reserved time.
        Add the missing detail, then preview the plan from Today.
      </p>

      {needsAttention.length > 0 ? (
        <ul className="inbox-list">
          {needsAttention.map(({ task, attention }) => (
            <li key={task.id}>
              <button
                className="task-check"
                type="button"
                onClick={() => onToggleTask(task.id)}
                aria-label={`Complete: ${task.title}`}
              />
              <div className="inbox-task-copy">
                <div className="inbox-task-heading">
                  <strong>{task.title}</strong>
                  <span className="inbox-reason">{attention.label}</span>
                </div>
                <p className="inbox-guidance">{attention.detail}</p>
                <span className="inbox-meta">
                  <i data-type={task.schedulingType} />
                  {task.priority} priority
                  {task.due ? ` · due ${formatDue(task.due)}` : ""}
                  {task.estimatedMinutes ? ` · ${formatMinutes(task.estimatedMinutes)}` : ""}
                </span>
                {task.notes && <p className="inbox-notes">{task.notes}</p>}
                <div className={styles.rowEnd}>
                  <div className={styles.actions} aria-label={`Manage ${task.title}`}>
                    <button type="button" onClick={() => onEditTask(task.id)} aria-label={`Edit ${task.title}`}>
                      <Pencil aria-hidden="true" size={14} />
                    </button>
                    <button
                      type="button"
                      className={styles.danger}
                      onClick={() => setDeleteTask(task)}
                      aria-label={`Delete ${task.title}`}
                    >
                      <Trash2 aria-hidden="true" size={14} />
                    </button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="quiet-empty">
          <Inbox aria-hidden="true" size={28} strokeWidth={1.5} />
          <h2>{tasks.length === 0 ? "No tasks yet" : "Everything has a place"}</h2>
          <p>
            {tasks.length === 0
              ? "Tell LifeOS about something you need to finish, or add the task directly."
              : "Every open task has the detail and reserved time LifeOS needs right now."}
          </p>
          <button type="button" onClick={onAdd}>{tasks.length === 0 ? "Add your first task" : "Add another task"}</button>
        </div>
      )}

      <ConfirmActionSheet
        open={deleteTask !== null}
        title="Delete task?"
        message={deleteTask ? `“${deleteTask.title}” will be removed. This cannot be undone.` : ""}
        confirmLabel="Delete Task"
        destructive
        pending={deleting}
        onCancel={() => setDeleteTask(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
