import type { Routine } from "@lifeos/core";

export type RoutineInput = Pick<
  Routine,
  | "title"
  | "active"
  | "daysOfWeek"
  | "preferredWindow"
  | "estimatedMinutes"
  | "schedulingType"
  | "notes"
>;

export interface RoutineEntityFactoryOptions {
  id: string;
  now: string;
}

function normalizeDays(daysOfWeek: number[]): number[] {
  return [...new Set(daysOfWeek)]
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .sort((a, b) => a - b);
}

function normalizeInput(input: RoutineInput): RoutineInput {
  return {
    ...input,
    title: input.title.trim(),
    daysOfWeek: normalizeDays(input.daysOfWeek),
    notes: input.notes?.trim() || undefined,
  };
}

export function createRoutineEntity(
  input: RoutineInput,
  { id, now }: RoutineEntityFactoryOptions,
): Routine {
  const normalized = normalizeInput(input);
  return {
    ...normalized,
    id,
    createdAt: now,
    updatedAt: now,
    source: { kind: "manual" },
  };
}

export function editRoutineEntity(
  routine: Routine,
  input: RoutineInput,
  now: string,
): Routine {
  const normalized = normalizeInput(input);
  return {
    ...routine,
    ...normalized,
    updatedAt: now,
    planned: undefined,
  };
}

export function setRoutineActiveEntity(
  routine: Routine,
  active: boolean,
  now: string,
): Routine {
  if (routine.active === active) return routine;
  return {
    ...routine,
    active,
    updatedAt: now,
    planned: undefined,
  };
}
