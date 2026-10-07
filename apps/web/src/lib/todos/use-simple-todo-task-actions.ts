"use client";

import type { Task, WorkSession } from "@lifeos/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import {
  buildTodoTaskModel,
  todoPlacedNotes,
  todoTaskList,
  todoTasksInList,
  type TodoList,
} from "@/lib/todos/simple-todo-model";

type TodoMutate = ReturnType<typeof useSharedTodos>["mutate"];

export function useSimpleTodoTaskActions(
  tasks: Task[],
  workSessions: WorkSession[],
  mutate: TodoMutate,
) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [notice, setNotice] = useState<{ text: string; transient: boolean } | null>(null);
  const [undoDeleteVisible, setUndoDeleteVisible] = useState(false);
  const [completingIds, setCompletingIds] = useState<Set<string>>(() => new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const deletedTasks = useRef<Task[]>([]);

  const tasksById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const taskModel = useMemo(() => buildTodoTaskModel(tasks), [tasks]);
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

  const onToggleTask = useCallback((id: string) => {
    const task = tasksById.get(id);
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

    window.setTimeout(() => {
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
    }, 170);
  }, [clearUndo, mutate, setMessage, tasksById]);

  const onDeleteTask = useCallback(async (id: string, propagate = false) => {
    const task = tasksById.get(id);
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
  }, [clearUndo, mutate, setMessage, tasksById]);

  const undoLastDelete = useCallback(async () => {
    const task = deletedTasks.current.pop();
    if (!task) return;
    try {
      await mutate("create", crypto.randomUUID(), task);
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
    const dragged = tasksById.get(draggedId);
    const sourceList = dragged ? todoTaskList(dragged) : null;
    if (!dragged || !sourceList || dragged.completed) return;

    const sourceItems = todoTasksInList(taskModel, sourceList);
    const targetItems = todoTasksInList(taskModel, targetList);
    const nextSource = sourceItems.filter((task) => task.id !== draggedId);
    const nextTarget = sourceList === targetList
      ? [...nextSource]
      : targetItems.filter((task) => task.id !== draggedId);
    const insertAt = beforeId ? nextTarget.findIndex((task) => task.id === beforeId) : nextTarget.length;
    nextTarget.splice(insertAt < 0 ? nextTarget.length : insertAt, 0, dragged);

    const updates = new Map<string, { task: Task; list: TodoList; order: number }>();
    if (sourceList !== targetList) {
      nextSource.forEach((task, index) => updates.set(task.id, { task, list: sourceList, order: (index + 1) * 1000 }));
    }
    nextTarget.forEach((task, index) => updates.set(task.id, { task, list: targetList, order: (index + 1) * 1000 }));

    try {
      await Promise.all([...updates.values()].map(({ task, list, order }) =>
        mutate("update", task.id, { notes: todoPlacedNotes(task, list, order) })));
    } catch (error) {
      clearUndo();
      setMessage(error instanceof Error ? error.message : "Could not move task.");
      if (propagate) throw error;
    } finally {
      setDraggingId(null);
    }
  }, [clearUndo, mutate, setMessage, taskModel, tasksById]);

  const startEditingTask = useCallback((task: Task) => {
    setEditingId(task.id);
    setEditingTitle(task.title);
  }, []);

  const commitEditingTask = useCallback((task: Task) => {
    const title = editingTitle.trim();
    if (!title || title === task.title) {
      setEditingId(null);
      return;
    }
    void mutate("update", task.id, { title })
      .then(() => setEditingId(null))
      .catch((error) => {
        clearUndo();
        setMessage(error instanceof Error ? error.message : "Could not update task.");
      });
  }, [clearUndo, editingTitle, mutate, setMessage]);

  const cancelEditingTask = useCallback(() => {
    setEditingId(null);
  }, []);

  useEffect(() => {
    function handleUndoDelete(event: KeyboardEvent) {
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
    editingId,
    editingTitle,
    setEditingTitle,
    selectedTask,
    setSelectedTask,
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
    onDeleteTask,
    undoLastDelete,
    moveTask,
    startEditingTask,
    commitEditingTask,
    cancelEditingTask,
  };
}
