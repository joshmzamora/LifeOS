import type { EntityType, Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import {
  eventPlanningChanged,
  invalidateCommittedPlannedTimings,
  taskPlanningChanged,
} from "../lib/items/item-operations";

export interface InvalidatedEntityUpdate {
  entityType: "task" | "routine";
  entity: Task | Routine;
}

export interface PreparedEntitySave {
  entity: Event | Task | Routine;
  invalidated: InvalidatedEntityUpdate[];
}

function updatesFromInvalidation(
  invalidation: ReturnType<typeof invalidateCommittedPlannedTimings>,
  excluded?: { entityType: EntityType; id: string },
): InvalidatedEntityUpdate[] {
  return [
    ...invalidation.tasks
      .filter((entity) => excluded?.entityType !== "task" || entity.id !== excluded.id)
      .map((entity) => ({ entityType: "task" as const, entity })),
    ...invalidation.routines
      .filter((entity) => excluded?.entityType !== "routine" || entity.id !== excluded.id)
      .map((entity) => ({ entityType: "routine" as const, entity })),
  ];
}

export function prepareEntitySave(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  entity: Event | Task | Routine,
  now: string,
): PreparedEntitySave {
  if (entityType === "event") {
    const event = entity as Event;
    const existing = snapshot.events.find((item) => item.id === event.id);
    if (existing && !eventPlanningChanged(existing, event)) {
      return { entity, invalidated: [] };
    }
    return {
      entity,
      invalidated: updatesFromInvalidation(invalidateCommittedPlannedTimings(snapshot, now)),
    };
  }

  if (entityType === "task") {
    const task = entity as Task;
    const existing = snapshot.tasks.find((item) => item.id === task.id);
    if (existing && !taskPlanningChanged(existing, task)) {
      if (existing.completed === task.completed) {
        return { entity, invalidated: [] };
      }
      if (task.completed) {
        return { entity: { ...task, planned: undefined }, invalidated: [] };
      }
    }
    return {
      entity: { ...task, planned: undefined },
      invalidated: updatesFromInvalidation(
        invalidateCommittedPlannedTimings(snapshot, now),
        { entityType: "task", id: task.id },
      ),
    };
  }

  return { entity, invalidated: [] };
}

export function prepareEntityDelete(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  id: string,
  now: string,
): InvalidatedEntityUpdate[] {
  const exists = entityType === "event"
    ? snapshot.events.some((item) => item.id === id)
    : entityType === "task"
      ? snapshot.tasks.some((item) => item.id === id)
      : false;
  if (!exists) return [];

  return updatesFromInvalidation(
    invalidateCommittedPlannedTimings(snapshot, now),
    entityType === "task" ? { entityType, id } : undefined,
  );
}
