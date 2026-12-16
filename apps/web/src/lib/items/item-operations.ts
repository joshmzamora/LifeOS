import type { Event, LifeOSSnapshot, Task } from "@lifeos/core";

export type EventInput = Pick<
  Event,
  "title" | "start" | "end" | "category" | "schedulingType" | "notes" | "recurrence"
>;

export type TaskInput = Pick<
  Task,
  "title" | "due" | "estimatedMinutes" | "priority" | "schedulingType" | "notes"
>;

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

export function editEventEntity(event: Event, input: EventInput, now: string): Event {
  return {
    ...event,
    ...input,
    recurrence: input.recurrence,
    title: input.title.trim(),
    notes: normalizeOptionalText(input.notes),
    updatedAt: now,
  };
}

export function editTaskEntity(task: Task, input: TaskInput, now: string): Task {
  return {
    ...task,
    ...input,
    due: input.due,
    estimatedMinutes: input.estimatedMinutes,
    title: input.title.trim(),
    notes: normalizeOptionalText(input.notes),
    updatedAt: now,
  };
}

export function setTaskCompletedEntity(task: Task, completed: boolean, now: string): Task {
  if (task.completed === completed) return task;
  if (!completed) {
    return {
      ...task,
      completed: false,
      updatedAt: now,
      completedAt: undefined,
    };
  }
  return {
    ...task,
    completed: true,
    updatedAt: now,
    completedAt: now,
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
    workSessions: snapshot.workSessions.filter((session) => session.taskId !== id),
  };
}
