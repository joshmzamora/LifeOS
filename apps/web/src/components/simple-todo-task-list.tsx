"use client";

import type { Task } from "@lifeos/core";
import { Check, Ellipsis } from "lucide-react";
import { displayDate } from "@/lib/dates/display-date";
import {
  todoDueState,
  todoDueTime,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

function dueLabel(task: Task): string | null {
  const dueAt = todoDueTime(task);
  if (dueAt === null) return null;
  const due = new Date(dueAt);
  if (todoDueState(task) === "overdue") return "Overdue";
  return displayDate(due);
}

export interface SimpleTodoTaskListProps {
  items: Task[];
  list?: TodoList;
  plannedTaskIds: Set<string>;
  completingIds: Set<string>;
  draggingId: string | null;
  onToggleTask(id: string): void;
  onDraggingChange(id: string | null): void;
  onMoveTask(draggedId: string, targetList: TodoList, beforeId?: string): Promise<void>;
  onSelectTask(task: Task): void;
}

export function SimpleTodoTaskList({
  items,
  list,
  plannedTaskIds,
  completingIds,
  draggingId,
  onToggleTask,
  onDraggingChange,
  onMoveTask,
  onSelectTask,
}: SimpleTodoTaskListProps) {
  return (
    <ul className={styles.list}>
      {items.map((task) => {
        const due = dueLabel(task);
        const planned = plannedTaskIds.has(task.id);
        const dueState = todoDueState(task);
        const metadata = [
          due,
          task.priority === "high" ? "High" : null,
          task.estimatedMinutes ? `${task.estimatedMinutes}m` : null,
          planned ? "Planned" : null,
        ].filter(Boolean).join(" · ");

        return (
          <li
            className={styles.item}
            key={task.id}
            data-done={task.completed}
            data-lifeos-task-row="true"
            data-lifeos-task-completed={task.completed}
            data-completing={completingIds.has(task.id)}
            data-dragging={draggingId === task.id}
            data-due-state={dueState}
            data-priority={task.priority}
            draggable={Boolean(list) && !task.completed}
            onDragStart={(event) => {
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
            <button className={styles.check} data-lifeos-task-toggle="true" type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? "Mark incomplete" : "Mark complete"}>
              {task.completed ? <Check aria-hidden="true" size={12} strokeWidth={3} /> : null}
            </button>

              <button className={styles.itemText} data-lifeos-task-edit="true" type="button" onClick={() => onSelectTask(task)}>
                <span>{task.title}</span>
                {metadata && <small>{metadata}</small>}
              </button>


              <button className={styles.rowOptions} type="button" aria-label={`Options for ${task.title}`} onClick={() => onSelectTask(task)}>
                <Ellipsis aria-hidden="true" size={18} />
              </button>

          </li>
        );
      })}
    </ul>
  );
}
