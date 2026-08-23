"use client";

import type { Task } from "@lifeos/core";
import { Check, ChevronRight, ListTodo, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ConfirmActionSheet } from "@/components/confirm-action-sheet";
import { tasksForTodayView, todoDueMeta } from "@/lib/today/today-todo";
import styles from "./item-management.module.css";
import mobileStyles from "./today-todo-list.module.css";

const TODAY_TASK_PREVIEW_LIMIT = 4;

export function TodayTodoList({
  tasks,
  selectedDate,
  now,
  onAddTask,
  onToggleTask,
  onEditTask,
  onDeleteTask,
}: {
  tasks: Task[];
  selectedDate: Date;
  now: Date;
  onAddTask(): void;
  onToggleTask(id: string): void;
  onEditTask(id: string): void;
  onDeleteTask(id: string): Promise<void>;
}) {
  const visibleTasks = tasksForTodayView(tasks, selectedDate, now);
  const previewTasks = visibleTasks.slice(0, TODAY_TASK_PREVIEW_LIMIT);
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openTodoWorkspace() {
    document.querySelector<HTMLButtonElement>('.sidebar .nav-item[data-index="1"]')?.click();
  }

  async function confirmDeleteTask() {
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
    <section className={styles.todoSection} aria-labelledby="today-todo-title">
      <div className={styles.todoHeader}>
        <div className={styles.todoTitle}>
          <span className={styles.todoTitleIcon} aria-hidden="true"><ListTodo size={17} /></span>
          <div className={styles.todoTitleCopy}>
            <h2 id="today-todo-title">Tasks</h2>
            <span>
              {visibleTasks.length === 0
                ? "Nothing open"
                : visibleTasks.length > TODAY_TASK_PREVIEW_LIMIT
                  ? `${visibleTasks.length} open · next ${TODAY_TASK_PREVIEW_LIMIT}`
                  : `${visibleTasks.length} open task${visibleTasks.length === 1 ? "" : "s"}`}
            </span>
          </div>
        </div>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <button className={`${styles.todoAdd} ${mobileStyles.action}`} type="button" onClick={openTodoWorkspace}>
            Open <ChevronRight aria-hidden="true" size={14} />
          </button>
          <button className={`${styles.todoAdd} ${mobileStyles.action}`} type="button" onClick={onAddTask}>
            <Plus aria-hidden="true" size={14} /> Task
          </button>
        </span>
      </div>

      {previewTasks.length > 0 ? (
        <ul className={styles.todoList}>
          {previewTasks.map((task) => {
            const due = todoDueMeta(task, now);
            return (
              <li className={`${styles.todoItem} ${mobileStyles.row}`} key={task.id} data-task-id={task.id}>
                <button
                  className={`${styles.todoCheck} ${mobileStyles.check}`}
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  aria-label={`Complete: ${task.title}`}
                >
                  <Check aria-hidden="true" size={14} strokeWidth={3} />
                </button>
                <div className={styles.todoCopy}>
                  <strong>{task.title}</strong>
                  <div className={styles.todoMeta}>
                    <span className={styles.todoDue} data-tone={due.tone}>{due.label}</span>
                    <span className={styles.todoPriority}>
                      <i data-type={task.schedulingType} />
                      {task.priority} priority
                    </span>
                    {task.estimatedMinutes ? <span>{task.estimatedMinutes} min</span> : null}
                  </div>
                </div>
                <div className={`${styles.actions} ${mobileStyles.manage}`} aria-label={`Manage ${task.title}`}>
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
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.todoEmpty}>
          <div>
            <strong>All clear</strong>
            <span>Add something you want to get done, even if it does not have a deadline yet.</span>
          </div>
          <button className={`${styles.todoAdd} ${mobileStyles.action}`} type="button" onClick={onAddTask}>Add task</button>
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
        onConfirm={() => void confirmDeleteTask()}
      />
    </section>
  );
}
