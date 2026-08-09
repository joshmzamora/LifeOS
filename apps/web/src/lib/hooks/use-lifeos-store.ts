"use client";

import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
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
  addTask(input: NewTaskInput): Promise<void>;
  toggleTask(id: string): Promise<void>;
  addRoutine(input: NewRoutineInput): Promise<void>;
  updateRoutine(id: string, input: NewRoutineInput): Promise<void>;
  setRoutineActive(id: string, active: boolean): Promise<void>;
  deleteRoutine(id: string): Promise<void>;
}

export type NewEventInput = Pick<
  Event,
  "title" | "start" | "end" | "category" | "schedulingType" | "notes" | "recurrence"
>;

export type NewTaskInput = Pick<
  Task,
  "title" | "due" | "estimatedMinutes" | "priority" | "schedulingType" | "notes"
>;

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
    const routine = data.routines.find((item) => item.id === id);
    if (!routine) return;
    await repository.current.delete("routine", id);
    setData((current) => ({
      ...current,
      routines: current.routines.filter((item) => item.id !== id),
    }));
  }, [data.routines]);

  return {
    data,
    loading,
    error,
    refresh,
    addEvent,
    addTask,
    toggleTask,
    addRoutine,
    updateRoutine,
    setRoutineActive,
    deleteRoutine,
  };
}
