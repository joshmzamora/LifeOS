import type { AtomicLifeOSIntent, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import { removeEventFromSnapshot, removeTaskFromSnapshot, setTaskCompletedEntity } from "@/lib/items/item-operations";
import { LifeChangeRequestError } from "@/lib/commands/life-change-client";
import { setRoutineActiveEntity } from "@/lib/routines/routine-operations";
import {
  completeWorkSessionEntity,
  skipWorkSessionEntity,
  startWorkSessionEntity,
} from "@/lib/work-sessions/work-session-operations";

export type OfflineMutationStatus = "pending" | "failed";

export interface OfflineMutationRecord {
  id: string;
  workspaceId: string;
  command: LifeOSCommand;
  summary: string;
  status: OfflineMutationStatus;
  enqueuedAt: string;
  attemptCount: number;
  lastAttemptAt?: string;
  lastError?: string;
}

export interface QueuedLifeOSMutationResult {
  queued: true;
  queueId: string;
  summary: string;
}

export function createOfflineMutationRecord(
  workspaceId: string,
  command: LifeOSCommand,
): OfflineMutationRecord {
  return {
    id: command.id,
    workspaceId,
    command,
    summary: command.interpretation.summary,
    status: "pending",
    enqueuedAt: command.receivedAt,
    attemptCount: 0,
  };
}

export function isTransientOfflineMutationError(error: unknown): boolean {
  if (error instanceof LifeChangeRequestError) {
    if (error.status === undefined) return true;
    return error.status === 408
      || error.status === 425
      || error.status === 429
      || error.status === 502
      || error.status === 503
      || error.status === 504;
  }
  if (error instanceof TypeError) return true;
  if (error instanceof DOMException) {
    return error.name === "AbortError" || error.name === "TimeoutError" || error.name === "NetworkError";
  }
  if (error instanceof Error) {
    return error.name === "AbortError" || error.name === "TimeoutError" || error.name === "NetworkError";
  }
  return false;
}

function requireTask(snapshot: LifeOSSnapshot, id: string) {
  const task = snapshot.tasks.find((item) => item.id === id);
  if (!task) throw new Error("That task is no longer available in the saved plan.");
  return task;
}

function requireRoutine(snapshot: LifeOSSnapshot, id: string) {
  const routine = snapshot.routines.find((item) => item.id === id);
  if (!routine) throw new Error("That routine is no longer available in the saved plan.");
  return routine;
}

function requireWorkSession(snapshot: LifeOSSnapshot, id: string) {
  const session = snapshot.workSessions.find((item) => item.id === id);
  if (!session) throw new Error("That work session is no longer available in the saved plan.");
  return session;
}

export function projectOfflineMutation(
  snapshot: LifeOSSnapshot,
  intent: AtomicLifeOSIntent,
  at: string,
): LifeOSSnapshot {
  if (intent.kind === "delete_entity") {
    if (intent.entityType === "event") return removeEventFromSnapshot(snapshot, intent.entityId);
    if (intent.entityType === "task") return removeTaskFromSnapshot(snapshot, intent.entityId);
    if (intent.entityType === "routine") {
      return { ...snapshot, routines: snapshot.routines.filter((item) => item.id !== intent.entityId) };
    }
    if (intent.entityType === "workSession") {
      return { ...snapshot, workSessions: snapshot.workSessions.filter((item) => item.id !== intent.entityId) };
    }
    return snapshot;
  }

  if (intent.kind === "set_task_status") {
    const task = requireTask(snapshot, intent.taskId);
    const updated = setTaskCompletedEntity(task, intent.status === "completed", at);
    return {
      ...snapshot,
      tasks: snapshot.tasks.map((item) => item.id === updated.id ? updated : item),
    };
  }

  if (intent.kind === "set_routine_active") {
    const routine = requireRoutine(snapshot, intent.routineId);
    const updated = setRoutineActiveEntity(routine, intent.active, at);
    return {
      ...snapshot,
      routines: snapshot.routines.map((item) => item.id === updated.id ? updated : item),
    };
  }

  if (intent.kind === "start_work_session") {
    const session = requireWorkSession(snapshot, intent.workSessionId);
    const updated = startWorkSessionEntity(session, intent.startedAt ?? at);
    return {
      ...snapshot,
      workSessions: snapshot.workSessions.map((item) => item.id === updated.id ? updated : item),
    };
  }

  if (intent.kind === "complete_work_session") {
    const session = requireWorkSession(snapshot, intent.workSessionId);
    const updated = completeWorkSessionEntity(session, intent.completedAt ?? at, intent.actualMinutes);
    return {
      ...snapshot,
      workSessions: snapshot.workSessions.map((item) => item.id === updated.id ? updated : item),
    };
  }

  if (intent.kind === "skip_work_session") {
    const session = requireWorkSession(snapshot, intent.workSessionId);
    const updated = skipWorkSessionEntity(session, intent.skippedAt ?? at, intent.reason);
    return {
      ...snapshot,
      workSessions: snapshot.workSessions.map((item) => item.id === updated.id ? updated : item),
    };
  }

  throw new Error(`Offline queueing is not supported for ${intent.kind}.`);
}

export function projectPendingOfflineMutations(
  snapshot: LifeOSSnapshot,
  mutations: OfflineMutationRecord[],
): LifeOSSnapshot {
  return mutations
    .filter((item) => item.status === "pending")
    .sort((a, b) => a.enqueuedAt.localeCompare(b.enqueuedAt) || a.id.localeCompare(b.id))
    .reduce((current, item) => {
      try {
        return projectOfflineMutation(current, item.command.intent, item.command.receivedAt);
      } catch {
        return current;
      }
    }, snapshot);
}
