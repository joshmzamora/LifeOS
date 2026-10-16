import type { AdaptiveRoutinePolicy, Routine } from "@lifeos/core";

export type RoutineInput = Pick<
  Routine,
  | "title"
  | "active"
  | "daysOfWeek"
  | "preferredWindow"
  | "estimatedMinutes"
  | "schedulingType"
  | "adaptive"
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

function normalizeAdaptive(policy?: AdaptiveRoutinePolicy): AdaptiveRoutinePolicy | undefined {
  if (!policy) return undefined;
  const preferredDays = normalizeDays(policy.preferredDays ?? []);
  const avoidDays = normalizeDays(policy.avoidDays ?? []);
  return {
    timesPerWeek: Math.max(1, Math.min(7, Math.round(policy.timesPerWeek))),
    ...(preferredDays.length > 0 ? { preferredDays } : {}),
    ...(avoidDays.length > 0 ? { avoidDays } : {}),
    ...(policy.recoveryHours !== undefined
      ? { recoveryHours: Math.max(0, Math.min(168, policy.recoveryHours)) }
      : {}),
  };
}

function normalizeInput(input: RoutineInput): RoutineInput {
  return {
    ...input,
    title: input.title.trim(),
    daysOfWeek: normalizeDays(input.daysOfWeek),
    adaptive: normalizeAdaptive(input.adaptive),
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
