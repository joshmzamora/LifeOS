"use client";

import type { Event, LifeOSSnapshot, Task } from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";

interface LifeOSStore {
  data: LifeOSSnapshot;
  loading: boolean;
  error: string | null;
  addEvent(input: NewEventInput): Promise<void>;
  addTask(input: NewTaskInput): Promise<void>;
  toggleTask(id: string): Promise<void>;
  replaceTask(task: Task): void;
  refresh(): Promise<void>;
}

export type NewEventInput = Pick<
  Event,
  "title" | "start" | "end" | "category" | "schedulingType" | "notes" | "recurrence"
>;

export type NewTaskInput = Pick<
  Task,
  "title" | "due" | "estimatedMinutes" | "priority" | "schedulingType" | "notes"
>;

export function useLifeOSStore(userId: string): LifeOSStore {
  const repository = useRef<WorkerLifeOSRepository | null>(null);
  const [data, setData] = useState<LifeOSSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const nextRepository = new WorkerLifeOSRepository(userId);
    repository.current = nextRepository;
    let cancelled = false;

    nextRepository
      .getSnapshot()
      .then((snapshot) => {
        if (!cancelled) setData(snapshot);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        const message = caught instanceof Error ? caught.message : "Your schedule could not be opened.";
        setError(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (repository.current === nextRepository) repository.current = null;
    };
  }, [userId]);

  const refresh = useCallback(async () => {
    if (!repository.current) return;
    try {
      setData(await repository.current.getSnapshot());
      setError(null);
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "Your LifeOS data could not be refreshed.");
    }
  }, []);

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

  const replaceTask = useCallback((task: Task) => {
    setData((current) => ({
      ...current,
      tasks: current.tasks.map((item) => (item.id === task.id ? task : item)),
    }));
  }, []);

  return { data, loading, error, addEvent, addTask, toggleTask, replaceTask, refresh };
}
