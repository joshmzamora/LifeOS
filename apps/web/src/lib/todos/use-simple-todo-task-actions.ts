"use client";

import type { Task, WorkSession } from "@lifeos/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { prefersStill } from "@/lib/pwa/motion-tokens";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import {
  buildTodoTaskModel,
  todoPlacedNotes,
  todoTaskList,
  todoTasksInList,
  type TodoList,
} from "@/lib/todos/simple-todo-model";

/** Long enough to see the tick drawn and the row fade (lifeos.css, "Round check"). */
const COMPLETE_MS = 440;

type TodoMutate = ReturnType<typeof useSharedTodos>["mutate"];

export function useSimpleTodoTaskActions(
  tasks: Task[],
  workSessions: WorkSession[],
  mutate: TodoMutate,
) {
  const [notice, setNotice] = useState<{ text: string; transient: boolean } | null>(null);
  const [undoDeleteVisible, setUndoDeleteVisible] = useState(false);
  const [completingIds, setCompletingIds] = useState<Set<string>>(() => new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const deletedTasks = useRef<Task[]>([]);

  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const taskModel = useMemo(() => buildTodoTaskModel(tasks), [tasks]);
  // Stable row handlers read the latest committed data, rather than changing
  // identity on every optimistic edit or incoming snapshot.
  const taskInputs = useRef({ tasksById, taskModel });
  useLayoutEffect(() => { taskInputs.current = { tasksById, taskModel }; }, [tasksById, taskModel]);
  const plannedTaskIds = useMemo(() => new Set(
    workSessions
      .filter((session) => session.status === "planned" || session.status === "in_progress")
      .map((session) => session.taskId),
  ), [workSessions]);

  const setMessage = useCallback((text: string | null, transient = false) => {
    setNotice(text ? { text, transient } : null);
  }, []);

  const clearUndo = useCallback(() => {
    setUndoDeleteVisible(false);
  }, []);

  const renameTask = useCallback(async (id: string, value: string) => {
    const title = value.trim();
    if (!title) throw new Error("Give this task a name.");
    if (title.length > 500) throw new Error("Keep the task under 500 characters.");
    if (taskInputs.current.tasksById.get(id)?.title === title) return;
    await mutate("update", id, { title });
  }, [mutate]);

  const onToggleTask = useCallback((id: string) => {
    const task = taskInputs.current.tasksById.get(id);
    if (!task) return;

    if (task.completed) {
      void mutate("update", id, { completed: false }).catch((error) => {
        clearUndo();
        setMessage(error instanceof Error ? error.message : "Could not update task.");
      });
      return;
    }

    setCompletingIds((current) => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });

    let saved = false;
    const save = () => {
      if (saved) return;
      saved = true;
      document.removeEventListener("visibilitychange", save);
      void mutate("update", id, { completed: true })
        .catch((error) => {
          clearUndo();
          setMessage(error instanceof Error ? error.message : "Could not update task.");
        })
        .finally(() => setCompletingIds((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        }));
    };
    window.setTimeout(save, prefersStill() ? 0 : COMPLETE_MS);
    // Leaving the app must not lose the change to an animation.
    document.addEventListener("visibilitychange", save);
  }, [clearUndo, mutate, setMessage]);

  const onDeleteTask = useCallback(async (id: string, propagate = false) => {
    const task = taskInputs.current.tasksById.get(id);
    if (!task) return;
    deletedTasks.current.push(task);
    try {
      await mutate("delete", id, {});
      setUndoDeleteVisible(true);
      setMessage(`Deleted “${task.title}”`, true);
    } catch (error) {
      const latest = deletedTasks.current.at(-1);
      if (latest?.id === id) deletedTasks.current.pop();
      clearUndo();
      setMessage(error instanceof Error ? error.message : "Could not delete task.");
      if (propagate) throw error;
    }
  }, [clearUndo, mutate, setMessage]);

  const undoLastDelete = useCallback(async () => {
    const task = deletedTasks.current.pop();
    if (!task) return;
    try {
      await mutate("restore", task.id, task);
      clearUndo();
      setMessage(`Restored “${task.title}”`, true);
    } catch (error) {
      deletedTasks.current.push(task);
      setUndoDeleteVisible(true);
      setMessage(error instanceof Error ? error.message : "Could not restore task.");
    }
  }, [clearUndo, mutate, setMessage]);

  const moveTask = useCallback(async (
    draggedId: string,
    targetList: TodoList,
    beforeId?: string,
    propagate = false,
  ) => {
    const { tasksById, taskModel } = taskInputs.current;
    const dragged = tasksById.get(draggedId);
    const sourceList = dragged ? todoTaskList(dragged) : null;
    if (!dragged || !sourceList || dragged.completed) return;

    const nextTarget = todoTasksInList(taskModel, targetList).filter((task) => task.id !== draggedId);
    const insertAt = beforeId ? nextTarget.findIndex((task) => task.id === beforeId) : nextTarget.length;
    nextTarget.splice(insertAt < 0 ? nextTarget.length : insertAt, 0, dragged);

    // Order lives in notes, so rewriting a task that kept its place would replace
    // notes just edited on another device. Removing a task never reorders the rest.
    const updates = nextTarget
      .map((task, index) => ({ task, notes: todoPlacedNotes(task, targetList, (index + 1) * 1000) }))
      .filter(({ task, notes }) => notes !== task.notes);

    try {
      await Promise.all(updates.map(({ task, notes }) => mutate("update", task.id, { notes })));
    } catch (error) {
      clearUndo();
      setMessage(error instanceof Error ? error.message : "Could not move task.");
      if (propagate) throw error;
    } finally {
      setDraggingId(null);
    }
  }, [clearUndo, mutate, setMessage]);

  useEffect(() => {
    function handleUndoDelete(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      const isUndo = (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && (event.key.toLowerCase() === "z" || event.code === "KeyZ");
      if (!isUndo || deletedTasks.current.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      void undoLastDelete();
    }
    window.addEventListener("keydown", handleUndoDelete, true);
    return () => window.removeEventListener("keydown", handleUndoDelete, true);
  }, [undoLastDelete]);

  useEffect(() => {
    if (!notice?.transient) return;
    const timer = window.setTimeout(() => {
      setNotice(null);
      clearUndo();
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [clearUndo, notice]);

  return {
    message: notice?.text ?? null,
    setMessage,
    undoAvailable: undoDeleteVisible,
    clearUndo,
    completingIds,
    draggingId,
    setDraggingId,
    tasksById,
    taskModel,
    plannedTaskIds,
    onToggleTask,
    renameTask,
    onDeleteTask,
    undoLastDelete,
    moveTask,
  };
}
