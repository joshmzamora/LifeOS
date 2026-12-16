import {
  eventBlocksTime,
  type EntityType,
  type Event,
  type LifeOSSnapshot,
  type Routine,
  type Task,
  type WorkSession,
} from "@lifeos/core";
import { eventOverlapsWindow } from "@lifeos/scheduler";
import { eventPlanningChanged, taskPlanningChanged } from "../lib/items/item-operations";
import { cancelWorkSessionEntity } from "../lib/work-sessions/work-session-operations";

export interface InvalidatedEntityUpdate {
  entityType: "workSession" | "routine";
  entity: WorkSession | Routine;
}

export interface PreparedEntitySave {
  entity: Event | Task | Routine | WorkSession;
  invalidated: InvalidatedEntityUpdate[];
}

function cancelPlannedSessions(
  sessions: WorkSession[],
  now: string,
  reason: string,
): InvalidatedEntityUpdate[] {
  return sessions
    .filter((session) => session.status === "planned")
    .map((session) => ({
      entityType: "workSession" as const,
      entity: cancelWorkSessionEntity(session, now, reason),
    }));
}

function clearConflictingRoutinePlans(
  routines: Routine[],
  event: Event,
  now: string,
): InvalidatedEntityUpdate[] {
  return routines
    .flatMap((routine) => {
      const planned = routine.planned ?? [];
      const retained = planned.filter((timing) => !eventOverlapsWindow(
        event,
        { start: timing.start, end: timing.end },
        timing.timeZone ?? "UTC",
      ));
      if (retained.length === planned.length) return [];
      return [{
        entityType: "routine" as const,
        entity: {
          ...routine,
          planned: retained.length > 0 ? retained : undefined,
          updatedAt: now,
        },
      }];
    });
}

export function prepareEntitySave(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  entity: Event | Task | Routine | WorkSession,
  now: string,
): PreparedEntitySave {
  if (entityType === "event") {
    const event = entity as Event;
    if (!eventBlocksTime(event)) return { entity, invalidated: [] };
    const existing = snapshot.events.find((item) => item.id === event.id);
    if (existing && !eventPlanningChanged(existing, event)) return { entity, invalidated: [] };
    return {
      entity,
      invalidated: [
        ...cancelPlannedSessions(
          snapshot.workSessions.filter((session) =>
            eventOverlapsWindow(
              event,
              { start: session.plannedStart, end: session.plannedEnd },
              session.timeZone ?? "UTC",
            )),
          now,
          "Cancelled because this WorkSession conflicts with a changed calendar commitment.",
        ),
        ...clearConflictingRoutinePlans(snapshot.routines, event, now),
      ],
    };
  }

  if (entityType === "task") {
    const task = entity as Task;
    const existing = snapshot.tasks.find((item) => item.id === task.id);
    if (!existing || !taskPlanningChanged(existing, task)) return { entity, invalidated: [] };
    return {
      entity,
      invalidated: cancelPlannedSessions(
        snapshot.workSessions.filter((session) => session.taskId === task.id),
        now,
        "Cancelled because the task's scheduling constraints changed.",
      ),
    };
  }

  return { entity, invalidated: [] };
}
