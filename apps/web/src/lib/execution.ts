import type { Routine, Task } from "@lifeos/core";

export type ExecutableEntityType = "task" | "routine";
export type ExecutableEntity = Task | Routine;

function timestamp(value: string, field: string): number {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw new Error(`${field} must be a valid ISO timestamp`);
  return parsed;
}

export function isExecutionActive(entity: ExecutableEntity): boolean {
  return Boolean(entity.actual?.startedAt && !entity.actual.completedAt);
}

export function startEntityExecution<T extends ExecutableEntity>(entity: T, occurredAt: string): T {
  timestamp(occurredAt, "occurredAt");
  if (isExecutionActive(entity)) return entity;
  if ("completed" in entity && entity.completed) {
    throw new Error("Completed tasks must be reopened before they can be started again");
  }

  return {
    ...entity,
    updatedAt: occurredAt,
    actual: {
      startedAt: occurredAt,
      completedAt: undefined,
      actualMinutes: undefined,
    },
  } as T;
}

export function completeEntityExecution<T extends ExecutableEntity>(entity: T, occurredAt: string): T {
  const completedAt = timestamp(occurredAt, "occurredAt");
  const startedAtValue = entity.actual?.startedAt;
  if (!startedAtValue) throw new Error("This item has not been started");

  const startedAt = timestamp(startedAtValue, "actual.startedAt");
  if (completedAt < startedAt) throw new Error("Completion cannot be earlier than the start time");
  const actualMinutes = Math.max(1, Math.ceil((completedAt - startedAt) / 60_000));
  const completion = {
    ...entity,
    updatedAt: occurredAt,
    actual: {
      ...entity.actual,
      completedAt: occurredAt,
      actualMinutes,
    },
  } as T;

  if ("completed" in completion) {
    return { ...completion, completed: true } as T;
  }
  return completion;
}

export function localDateForInstant(value: string, timeZone: string): string {
  const date = new Date(timestamp(value, "instant"));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) throw new Error(`Could not resolve local date in ${timeZone}`);
  return `${year}-${month}-${day}`;
}

export function completedOnLocalDate(
  entity: ExecutableEntity,
  localDate: string,
  timeZone: string,
): boolean {
  const completedAt = entity.actual?.completedAt;
  return Boolean(completedAt && localDateForInstant(completedAt, timeZone) === localDate);
}
