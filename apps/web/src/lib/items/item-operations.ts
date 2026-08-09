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
