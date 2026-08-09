import type { Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";

export type EventInput = Pick<
  Event,
  "title" | "start" | "end" | "category" | "schedulingType" | "notes" | "recurrence"
>;

export type TaskInput = Pick<
  Task,
  "title" | "due" | "estimatedMinutes" | "priority" | "schedulingType" | "notes"
>;

export interface PlannedTimingInvalidation {
  snapshot: LifeOSSnapshot;
  tasks: Task[];
  routines: Routine[];
}

function normalizeOptionalText(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

function stable(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
    .join(",")}}`;
}

export function eventPlanningChanged(event: Event, candidate: Event): boolean {
  return (
    event.start !== candidate.start ||
    event.end !== candidate.end ||
    event.schedulingType !== candidate.schedulingType ||
    stable(event.recurrence) !== stable(candidate.recurrence)
  );
}

export function taskPlanningChanged(task: Task, candidate: Task): boolean {
  return (
    task.due !== candidate.due ||
    task.estimatedMinutes !== candidate.estimatedMinutes ||
    task.priority !== candidate.priority ||
    task.schedulingType !== candidate.schedulingType
  );
}

function invalidateEntityPlans<T extends Task | Routine>(entity: T, now: string): T | null {
  if (!entity.planned?.length) return null;
  return {
    ...entity,
    planned: undefined,
    updatedAt: now,
  };
}

export function invalidateCommittedPlannedTimings(
  snapshot: LifeOSSnapshot,
  now: string,
): PlannedTimingInvalidation {
  const taskUpdates: Task[] = [];
  const routineUpdates: Routine[] = [];
  const tasks = snapshot.tasks.map((task) => {
    const updated = invalidateEntityPlans(task, now);
    if (updated) taskUpdates.push(updated);
    return updated ?? task;
  });
  const routines = snapshot.routines.map((routine) => {
    const updated = invalidateEntityPlans(routine, now);
    if (updated) routineUpdates.push(updated);
    return updated ?? routine;
  });

  return {
    snapshot: { ...snapshot, tasks, routines },
    tasks: taskUpdates,
    routines: routineUpdates,
  };
}

export function editEventEntity(event: Event, input: EventInput, now: string): Event {
  return {
    ...event,
    ...input,
    title: input.title.trim(),
    notes: normalizeOptionalText(input.notes),
    updatedAt: now,
  };
}

export function editTaskEntity(task: Task, input: TaskInput, now: string): Task {
  return {
    ...task,
    ...input,
    title: input.title.trim(),
    notes: normalizeOptionalText(input.notes),
    updatedAt: now,
  };
}

export function startTaskEntity(task: Task, now: string): Task {
  if (task.completed || task.actual?.startedAt) return task;
  return {
    ...task,
    updatedAt: now,
    actual: {
      ...task.actual,
      startedAt: now,
    },
  };
}

export function setTaskCompletedEntity(task: Task, completed: boolean, now: string): Task {
  if (task.completed === completed) return task;
  if (!completed) {
    return {
      ...task,
      completed: false,
      updatedAt: now,
      actual: undefined,
    };
  }

  const startedAt = task.actual?.startedAt;
  const elapsedMinutes = startedAt
    ? Math.max(1, Math.round((Date.parse(now) - Date.parse(startedAt)) / 60000))
    : undefined;
  return {
    ...task,
    completed: true,
    updatedAt: now,
    actual: {
      ...task.actual,
      completedAt: now,
      actualMinutes: Number.isFinite(elapsedMinutes) ? elapsedMinutes : undefined,
    },
  };
}

export function removeEventFromSnapshot(snapshot: LifeOSSnapshot, id: string): LifeOSSnapshot {
  return {
    ...snapshot,
    events: snapshot.events.filter((event) => event.id !== id),
  };
}

export function removeTaskFromSnapshot(snapshot: LifeOSSnapshot, id: string): LifeOSSnapshot {
  return {
    ...snapshot,
    tasks: snapshot.tasks.filter((task) => task.id !== id),
  };
}
