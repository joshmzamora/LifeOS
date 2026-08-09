import type { Event, LifeOSSnapshot, RecurrenceRule, Routine, Task } from "@lifeos/core";

export type EventInput = Pick<
  Event,
  "title" | "start" | "end" | "category" | "schedulingType" | "notes" | "recurrence"
>;

export type TaskInput = Pick<
  Task,
  "title" | "due" | "estimatedMinutes" | "priority" | "schedulingType" | "completed" | "notes"
>;

export interface EntityFactoryOptions {
  id: string;
  now: string;
}

export interface PlannedTimingInvalidation {
  snapshot: LifeOSSnapshot;
  tasks: Task[];
  routines: Routine[];
}

function normalizeRecurrence(recurrence: RecurrenceRule | undefined): RecurrenceRule | undefined {
  if (!recurrence) return undefined;
  return {
    ...recurrence,
    daysOfWeek: recurrence.daysOfWeek
      ? [...new Set(recurrence.daysOfWeek)]
          .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
          .sort((a, b) => a - b)
      : undefined,
  };
}

function normalizeEventInput(input: EventInput): EventInput {
  return {
    ...input,
    title: input.title.trim(),
    notes: input.notes?.trim() || undefined,
    recurrence: normalizeRecurrence(input.recurrence),
  };
}

function normalizeTaskInput(input: TaskInput): TaskInput {
  return {
    ...input,
    title: input.title.trim(),
    due: input.due || undefined,
    estimatedMinutes: input.estimatedMinutes || undefined,
    notes: input.notes?.trim() || undefined,
  };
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

export function eventPlanningChanged(event: Event, input: EventInput): boolean {
  const normalized = normalizeEventInput(input);
  return (
    event.start !== normalized.start ||
    event.end !== normalized.end ||
    event.schedulingType !== normalized.schedulingType ||
    stable(event.recurrence) !== stable(normalized.recurrence)
  );
}

export function taskPlanningChanged(task: Task, input: TaskInput): boolean {
  const normalized = normalizeTaskInput(input);
  return (
    task.due !== normalized.due ||
    task.estimatedMinutes !== normalized.estimatedMinutes ||
    task.priority !== normalized.priority ||
    task.schedulingType !== normalized.schedulingType ||
    task.completed !== normalized.completed
  );
}

export function createEventEntity(
  input: EventInput,
  { id, now }: EntityFactoryOptions,
): Event {
  return {
    ...normalizeEventInput(input),
    id,
    createdAt: now,
    updatedAt: now,
    source: { kind: "manual" },
  };
}

export function editEventEntity(event: Event, input: EventInput, now: string): Event {
  return {
    ...event,
    ...normalizeEventInput(input),
    updatedAt: now,
  };
}

export function createTaskEntity(
  input: Omit<TaskInput, "completed"> & { completed?: boolean },
  { id, now }: EntityFactoryOptions,
): Task {
  const normalized = normalizeTaskInput({ ...input, completed: input.completed ?? false });
  return {
    ...normalized,
    id,
    createdAt: now,
    updatedAt: now,
    source: { kind: "manual" },
  };
}

export function editTaskEntity(task: Task, input: TaskInput, now: string): Task {
  const planningChanged = taskPlanningChanged(task, input);
  const normalized = normalizeTaskInput(input);
  const completedAt = normalized.completed
    ? task.actual?.completedAt ?? now
    : undefined;

  return {
    ...task,
    ...normalized,
    updatedAt: now,
    planned: planningChanged ? undefined : task.planned,
    actual: {
      ...task.actual,
      completedAt,
    },
  };
}

export function setTaskCompletedEntity(task: Task, completed: boolean, now: string): Task {
  if (task.completed === completed) return task;
  return editTaskEntity(task, {
    title: task.title,
    due: task.due,
    estimatedMinutes: task.estimatedMinutes,
    priority: task.priority,
    schedulingType: task.schedulingType,
    completed,
    notes: task.notes,
  }, now);
}

export function plannedFingerprintsForTask(task: Task): Set<string> {
  return new Set((task.planned ?? []).map((timing) => timing.planFingerprint));
}

function invalidateEntityPlans<T extends Task | Routine>(
  entity: T,
  now: string,
  fingerprints?: ReadonlySet<string>,
): T | null {
  const existing = entity.planned ?? [];
  const next = fingerprints
    ? existing.filter((timing) => !fingerprints.has(timing.planFingerprint))
    : [];
  if (next.length === existing.length) return null;
  return {
    ...entity,
    planned: next.length > 0 ? next : undefined,
    updatedAt: now,
  };
}

export function invalidateCommittedPlannedTimings(
  snapshot: LifeOSSnapshot,
  now: string,
  fingerprints?: ReadonlySet<string>,
): PlannedTimingInvalidation {
  const taskUpdates: Task[] = [];
  const routineUpdates: Routine[] = [];

  const tasks = snapshot.tasks.map((task) => {
    const updated = invalidateEntityPlans(task, now, fingerprints);
    if (updated) taskUpdates.push(updated);
    return updated ?? task;
  });
  const routines = snapshot.routines.map((routine) => {
    const updated = invalidateEntityPlans(routine, now, fingerprints);
    if (updated) routineUpdates.push(updated);
    return updated ?? routine;
  });

  return {
    snapshot: { ...snapshot, tasks, routines },
    tasks: taskUpdates,
    routines: routineUpdates,
  };
}
