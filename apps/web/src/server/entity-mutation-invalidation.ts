import type { EntityType, Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import {
  eventPlanningChanged,
  invalidateCommittedPlannedTimings,
  plannedFingerprintsForTask,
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
    const existing = snapshot.events.find((item) => item.id === entity.id);
    if (!existing || !eventPlanningChanged(existing, entity as Event)) {
      return { entity, invalidated: [] };
    }
    const invalidation = invalidateCommittedPlannedTimings(snapshot, now);
    return { entity, invalidated: updatesFromInvalidation(invalidation) };
  }

  if (entityType === "task") {
    const existing = snapshot.tasks.find((item) => item.id === entity.id);
    const task = entity as Task;
    if (!existing || !taskPlanningChanged(existing, task)) {
      return { entity, invalidated: [] };
    }

    const fingerprints = plannedFingerprintsForTask(existing);
    const invalidation = fingerprints.size > 0
      ? invalidateCommittedPlannedTimings(snapshot, now, fingerprints)
      : null;
    return {
      entity: { ...task, planned: undefined },
      invalidated: invalidation
        ? updatesFromInvalidation(invalidation, { entityType: "task", id: task.id })
        : [],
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
  if (entityType === "event") {
    return updatesFromInvalidation(invalidateCommittedPlannedTimings(snapshot, now));
  }

  if (entityType === "task") {
    const task = snapshot.tasks.find((item) => item.id === id);
    if (!task) return [];
    const fingerprints = plannedFingerprintsForTask(task);
    if (fingerprints.size === 0) return [];
    return updatesFromInvalidation(
      invalidateCommittedPlannedTimings(snapshot, now, fingerprints),
      { entityType: "task", id },
    );
  }

  return [];
}
