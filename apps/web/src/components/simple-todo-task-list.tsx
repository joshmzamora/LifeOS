"use client";

import type { Task } from "@lifeos/core";
import { Check, Ellipsis } from "lucide-react";
import { memo, useId, useRef, useState } from "react";
import { displayDate } from "@/lib/dates/display-date";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { useProgressiveList } from "@/lib/hooks/use-progressive-list";
import {
  todoDueState,
  todoDueTime,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

function dueLabel(task: Task, dueState: ReturnType<typeof todoDueState>, today: Date): string | null {
  const dueAt = todoDueTime(task);
  if (dueAt === null) return null;
  const due = new Date(dueAt);
  if (dueState === "overdue") return `Overdue · ${displayDate(due, today)}`;
  return displayDate(due, today);
}

export interface SimpleTodoTaskListProps {
  items: Task[];
  list?: TodoList;
  completingIds: Set<string>;
  draggingId: string | null;
  onToggleTask(id: string): void;
  onDraggingChange(id: string | null): void;
  onMoveTask(draggedId: string, targetList: TodoList, beforeId?: string): Promise<void>;
  onSelectTask(task: Task): void;
  onRenameTask(id: string, title: string): Promise<void>;
}

function EditableTaskTitle({ task, rename }: { task: Task; rename(id: string, title: string): Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const cancelled = useRef(false);
  const titleButton = useRef<HTMLButtonElement | null>(null);
  const errorId = useId();

  async function save(returnFocus = false) {
    if (draft === null || saving.current || cancelled.current) return;
    saving.current = true;
    setBusy(true);
    try {
      await rename(task.id, draft);
      setDraft(null);
      setError(null);
      if (returnFocus) requestAnimationFrame(() => titleButton.current?.focus());
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save. Your edit is still here.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  if (draft === null) return <button ref={titleButton} className={styles.itemText} data-lifeos-task-edit="true" type="button" aria-label={`Edit ${task.title}`} onClick={() => { cancelled.current = false; setDraft(task.title); }}><span>{task.title}</span></button>;

  return <div className="todo-title-editor">
    <textarea
      className={styles.inlineTitle}
      aria-label="Task name"
      aria-describedby={error ? errorId : undefined}
      aria-invalid={Boolean(error)}
      aria-busy={busy}
      readOnly={busy}
      autoFocus
      value={draft}
      ref={node => { if (node) { node.style.height = "auto"; node.style.height = `${node.scrollHeight}px`; } }}
      onChange={event => { setDraft(event.target.value); setError(null); }}
      onBlur={() => void save()}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || busy) return;
        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void save(true); }
        if (event.key === "Escape") { event.preventDefault(); cancelled.current = true; setDraft(null); setError(null); requestAnimationFrame(() => titleButton.current?.focus()); }
      }}
    />
    {error && <p id={errorId} role="alert">{error}</p>}
  </div>;
}

const TodoTaskRow = memo(function TodoTaskRow({
  task,
  list,
  completing,
  draggingId,
  currentDay,
  onToggleTask,
  onDraggingChange,
  onMoveTask,
  onSelectTask,
  onRenameTask,
}: Omit<SimpleTodoTaskListProps, "items" | "completingIds"> & { task: Task; completing: boolean; currentDay: string }) {
  const today = new Date(`${currentDay}T00:00:00`);
  const dueState = todoDueState(task, today.getTime());
  const due = task.completed ? null : dueLabel(task, dueState, today);
  return (
          <li
            className={styles.item}
            key={task.id}
            data-done={task.completed}
            data-lifeos-task-row="true"
            data-lifeos-task-completed={task.completed}
            data-completing={completing}
            data-dragging={draggingId === task.id}
            data-due-state={dueState}
            data-priority={task.priority}
            draggable={Boolean(list) && !task.completed}
            onDragStart={(event) => {
              if ((event.target as HTMLElement).closest(".todo-title-editor")) { event.preventDefault(); return; }
              if (!list) return;
              onDraggingChange(task.id);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", task.id);
            }}
            onDragEnd={() => onDraggingChange(null)}
            onDragOver={(event) => {
              if (!list || !draggingId || draggingId === task.id) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              if (!list) return;
              event.preventDefault();
              event.stopPropagation();
              const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
              if (draggedId && draggedId !== task.id) void onMoveTask(draggedId, list, task.id);
            }}
          >
            <button className={styles.check} data-lifeos-task-toggle="true" data-lifeos-haptic={task.completed ? "selection" : "success"} type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? `Mark ${task.title} incomplete` : `Mark ${task.title} complete`} aria-pressed={task.completed}>
              {task.completed ? <Check aria-hidden="true" size={12} strokeWidth={3} /> : null}
            </button>

              <div className="todo-task-copy">
                <EditableTaskTitle task={task} rename={onRenameTask} />
                {due && !task.completed && <small className="todo-task-due">{due}</small>}
              </div>


              <button className={styles.rowOptions} type="button" aria-label={`Options for ${task.title}`} onClick={() => onSelectTask(task)}>
                <Ellipsis aria-hidden="true" size={18} />
              </button>

          </li>
  );
});

export function SimpleTodoTaskList({ items, completingIds, ...props }: SimpleTodoTaskListProps) {
  const currentDay = useLocalDay();
  // A drag can target any row, including a not-yet-mounted tail.
  const visible = useProgressiveList(items.length, props.draggingId ? items.length : 0);
  return (
    <ul className={styles.list}>
      {items.slice(0, visible).map(task => <TodoTaskRow key={task.id} task={task} completing={completingIds.has(task.id)} currentDay={currentDay} {...props} />)}
    </ul>
  );
}
