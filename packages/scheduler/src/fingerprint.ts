import type { NormalizedSchedulerInput } from "./types";
import { sha256Hex } from "./sha256";

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    const next = record[key];
    if (next !== undefined) result[key] = stableValue(next);
  }
  return result;
}

export function canonicalStringify(value: unknown): string {
  return JSON.stringify(stableValue(value));
}

function sortById<T extends { id: string }>(values: T[]): T[] {
  return [...values].sort((a, b) => a.id.localeCompare(b.id));
}

export function canonicalSchedulerInput(input: NormalizedSchedulerInput): unknown {
  return {
    schedulerVersion: input.schedulerVersion,
    asOf: input.asOf,
    timezone: input.timezone,
    window: input.window,
    rules: input.rules,
    planningPreferences: input.planningPreferences,
    events: sortById(input.events).map((event) => ({
      id: event.id,
      start: event.start,
      end: event.end,
      recurrence: event.recurrence,
      category: event.category,
      schedulingType: event.schedulingType,
    })),
    tasks: sortById(input.tasks).map((task) => ({
      id: task.id,
      due: task.due,
      estimatedMinutes: task.estimatedMinutes,
      priority: task.priority,
      schedulingType: task.schedulingType,
      completed: task.completed,
    })),
    routines: sortById(input.routines).map((routine) => ({
      id: routine.id,
      preferredWindow: routine.preferredWindow,
      daysOfWeek: [...routine.daysOfWeek].sort((a, b) => a - b),
      estimatedMinutes: routine.estimatedMinutes,
      schedulingType: routine.schedulingType,
      active: routine.active,
    })),
    goals: sortById(input.goals).map((goal) => ({
      id: goal.id,
      status: goal.status,
      priority: goal.priority,
      targetDate: goal.targetDate,
    })),
    projects: sortById(input.projects).map((project) => ({
      id: project.id,
      status: project.status,
      priority: project.priority,
      targetDate: project.targetDate,
    })),
    habits: sortById(input.habits).map((habit) => ({
      id: habit.id,
      status: habit.status,
      cadence: habit.cadence,
      minimumDurationMinutes: habit.minimumDurationMinutes,
    })),
    constraints: sortById(input.constraints).map((constraint) => ({
      id: constraint.id,
      enabled: constraint.enabled,
      strength: constraint.strength,
      kind: constraint.kind,
      scope: constraint.scope,
      rule: constraint.rule,
    })),
    relationships: [...input.relationships]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((relationship) => ({
        id: relationship.id,
        type: relationship.type,
        from: relationship.from,
        to: relationship.to,
        role: relationship.role,
      })),
    executionHistory: sortById(input.executionHistory).map((execution) => ({
      id: execution.id,
      entityType: execution.entityType,
      entityId: execution.entityId,
      plannedBlockId: execution.plannedBlockId,
      occurrenceKey: execution.occurrenceKey,
      startedAt: execution.startedAt,
      endedAt: execution.endedAt,
      status: execution.status,
      actualMinutes: execution.actualMinutes,
      recordedAt: execution.recordedAt,
    })),
  };
}

export function fingerprintSchedulerInput(input: NormalizedSchedulerInput): string {
  // The previous plan is derived scheduler output, so it deliberately does not participate in
  // the external-input fingerprint. It may stabilize candidate scoring, but cannot cause a
  // fingerprint churn loop when the underlying user/execution state has not changed.
  return sha256Hex(canonicalStringify(canonicalSchedulerInput(input)));
}
