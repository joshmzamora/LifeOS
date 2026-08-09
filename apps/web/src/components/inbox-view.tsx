"use client";

import type { Task } from "@lifeos/core";
import { Check, Inbox, Pencil, Plus, Trash2 } from "lucide-react";
import styles from "@/components/item-actions.module.css";

interface InboxViewProps {
  tasks: Task[];
  onAdd(): void;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): void;
}

export function InboxView({ tasks, onAdd, onToggleTask, onEditTask, onDeleteTask }: InboxViewProps) {
  const unscheduled = tasks.filter((task) => !task.due);

  return (
    <div className="view inbox-view">
      <header className="view-header">
        <div>
          <p className="eyebrow">Unscheduled</p>
          <h1>Inbox</h1>
        </div>
        <button className="add-button" type="button" onClick={onAdd}>
          <Plus aria-hidden="true" size={18} />
          <span>Add task</span>
        </button>
      </header>

      <p className="view-intro">Tasks land here until you give them a date or the future scheduler proposes a time.</p>

      {unscheduled.length > 0 ? (
        <ul className="inbox-list">
          {unscheduled.map((task) => (
            <li key={task.id} data-completed={task.completed} className={styles.inboxRow}>
              <button
                className="task-check"
                type="button"
                onClick={() => onToggleTask(task.id)}
                aria-label={`${task.completed ? "Mark incomplete" : "Complete"}: ${task.title}`}
              >
                {task.completed && <Check aria-hidden="true" size={14} strokeWidth={3} />}
              </button>
              <div className="inbox-task-copy">
                <strong>{task.title}</strong>
                <span>
                  <i data-type={task.schedulingType} />
                  {task.schedulingType} · {task.priority} priority
                  {task.estimatedMinutes ? ` · ${task.estimatedMinutes} min` : ""}
                </span>
                {task.notes && <p>{task.notes}</p>}
              </div>
              <div className={styles.actions}>
                <button
                  type="button"
                  onClick={() => onEditTask(task.id)}
                  aria-label={`Edit task: ${task.title}`}
                  title="Edit task"
                >
                  <Pencil aria-hidden="true" size={14} />
                </button>
                <button
                  type="button"
                  className={styles.danger}
                  onClick={() => {
                    if (window.confirm(`Delete “${task.title}”? This cannot be undone.`)) onDeleteTask(task.id);
                  }}
                  aria-label={`Delete task: ${task.title}`}
                  title="Delete task"
                >
                  <Trash2 aria-hidden="true" size={14} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="quiet-empty">
          <Inbox aria-hidden="true" size={28} strokeWidth={1.5} />
          <h2>Your inbox is clear</h2>
          <p>Create a task without a due date and it will wait here.</p>
          <button type="button" onClick={onAdd}>Add a task</button>
        </div>
      )}
    </div>
  );
}
