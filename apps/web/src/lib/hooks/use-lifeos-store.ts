"use client";

import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  editEventEntity,
  editTaskEntity,
  removeEventFromSnapshot,
  removeTaskFromSnapshot,
  type EventInput,
  type TaskInput,
} from "@/lib/items/item-operations";
import {
  createRoutineEntity,
  editRoutineEntity,
  setRoutineActiveEntity,
  type RoutineInput,
} from "@/lib/routines/routine-operations";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";

interface LifeOSStore {
  data: LifeOSSnapshot;
  loading: boolean;
  error: string | null;
  refresh(): Promise<void>;
  addEvent(input: NewEventInput): Promise<void>;
  updateEvent(id: string, input: NewEventInput): Promise<void>;
  deleteEvent(id: string): Promise<void>;
  addTask(input: NewTaskInput): Promise<void>;
  updateTask(id: string, input: NewTaskInput): Promise<void>;
  deleteTask(id: string): Promise<void>;
  toggleTask(id: string): Promise<void>;
  addRoutine(input: NewRoutineInput): Promise<void>;
  updateRoutine(id: string, input: NewRoutineInput): Promise<void>;
  setRoutineActive(id: string, active: boolean): Promise<void>;
  deleteRoutine(id: string): Promise<void>;
}

export type NewEventInput = EventInput;
export type NewTaskInput = TaskInput;
export type NewRoutineInput = RoutineInput;

export function useLifeOSStore(): LifeOSStore {
  const repository = useRef<WorkerLifeOSRepository | null>(null);
  const [data, setData] = useState<LifeOSSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!repository.current) return;
    try {
      const snapshot = await repository.current.getSnapshot();
      setData(snapshot);
      setError(null);
    } catch {
      setError("Your schedule could not be opened. Check the Worker connection.");
    }
  }, []);

  useEffect(() => {
    repository.current = new WorkerLifeOSRepository();
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  const addEvent = useCallback(async (input: NewEventInput) => {
    if (!repository.current) return;
    const now = new Date().toISOString();
    const event: Event = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      source: { kind: "manual" },
    };
    await repository.current.saveEvent(event);
    setData((current) => ({ ...current, events: [...current.events, event] }));
  }, []);

  const updateEvent = useCallback(async (id: string, input: NewEventInput) => {
    if (!repository.current) return;
    const event = data.events.find((item) => item.id === id);
    if (!event) return;
    const updated = editEventEntity(event, input, new Date().toISOString());
    await repository.current.saveEvent(updated);
    setData((current) => ({
      ...current,
      events: current.events.map((item) => (item.id === id ? updated : item)),
    }));
  }, [data.events]);

  const deleteEvent = useCallback(async (id: string) => {
    if (!repository.current) return;
    await repository.current.delete("event", id);
    setData((current) => removeEventFromSnapshot(current, id));
  }, []);

  const addTask = useCallback(async (input: NewTaskInput) => {
    if (!repository.current) return;
    const now = new Date().toISOString();
    const task: Task = {
      ...input,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
      completed: false,
      source: { kind: "manual" },
    };
    await repository.current.saveTask(task);
    setData((current) => ({ ...current, tasks: [...current.tasks, task] }));
  }, []);

  const updateTask = useCallback(async (id: string, input: NewTaskInput) => {
    if (!repository.current) return;
    const task = data.tasks.find((item) => item.id === id);
    if (!task) return;
    const updated = editTaskEntity(task, input, new Date().toISOString());
    await repository.current.saveTask(updated);
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === id ? updated : item)),
    }));
  }, [data.tasks]);

  const deleteTask = useCallback(async (id: string) => {
    if (!repository.current) return;
    await repository.current.delete("task", id);
    setData((current) => removeTaskFromSnapshot(current, id));
  }, []);

  const toggleTask = useCallback(async (id: string) => {
    if (!repository.current) return;
    const task = data.tasks.find((item) => item.id === id);
    if (!task) return;

    const updatedAt = new Date().toISOString();
    const updatedTask: Task = {
      ...task,
      completed: !task.completed,
      updatedAt,
      actual: !task.completed
        ? { ...task.actual, completedAt: updatedAt }
        : { ...task.actual, completedAt: undefined },
    };

    await repository.current.saveTask(updatedTask);
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === id ? updatedTask : item)),
    }));
  }, [data.tasks]);

  const addRoutine = useCallback(async (input: NewRoutineInput) => {
    if (!repository.current) return;
    const routine = createRoutineEntity(input, {
      id: crypto.randomUUID(),
      now: new Date().toISOString(),
    });
    await repository.current.saveRoutine(routine);
    setData((current) => ({ ...current, routines: [...current.routines, routine] }));
  }, []);

  const updateRoutine = useCallback(async (id: string, input: NewRoutineInput) => {
    if (!repository.current) return;
    const routine = data.routines.find((item) => item.id === id);
    if (!routine) return;
    const updated = editRoutineEntity(routine, input, new Date().toISOString());
    await repository.current.saveRoutine(updated);
    setData((current) => ({
      ...current,
      routines: current.routines.map((item) => (item.id === id ? updated : item)),
    }));
  }, [data.routines]);

  const setRoutineActive = useCallback(async (id: string, active: boolean) => {
    if (!repository.current) return;
    const routine = data.routines.find((item) => item.id === id);
    if (!routine) return;
    const updated = setRoutineActiveEntity(routine, active, new Date().toISOString());
    if (updated === routine) return;
    await repository.current.saveRoutine(updated);
    setData((current) => ({
      ...current,
      routines: current.routines.map((item) => (item.id === id ? updated : item)),
    }));
  }, [data.routines]);

  const deleteRoutine = useCallback(async (id: string) => {
    if (!repository.current) return;
    await repository.current.delete("routine", id);
    setData((current) => ({
      ...current,
      routines: current.routines.filter((item) => item.id !== id),
    }));
  }, []);

  return {
    data,
    loading,
    error,
    refresh,
    addEvent,
    updateEvent,
    deleteEvent,
    addTask,
    updateTask,
    deleteTask,
    toggleTask,
    addRoutine,
    updateRoutine,
    setRoutineActive,
    deleteRoutine,
  };
}
