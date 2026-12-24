import type { ApplyLifeChangeProposalResponse, AtomicLifeOSIntent, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import { LifeChangeRequestError } from "@/lib/commands/life-change-client";
import { removeEventFromSnapshot, removeTaskFromSnapshot, setTaskCompletedEntity } from "@/lib/items/item-operations";
import { applyChoreDone } from "@/lib/todos/finish-chore";
import { setRoutineActiveEntity } from "@/lib/routines/routine-operations";
import {
  completeWorkSessionEntity,
  skipWorkSessionEntity,
  startWorkSessionEntity,
} from "@/lib/work-sessions/work-session-operations";

export type OfflineMutationStatus = "pending" | "failed" | "synced";

export interface OfflineMutationRecord {
  id: string;
  workspaceId: string;
  command: LifeOSCommand;
  summary: string;
  status: OfflineMutationStatus;
  enqueuedAt: string;
  attemptCount: number;
  snapshotBefore: LifeOSSnapshot;
  lastAttemptAt?: string;
  lastError?: string;
  syncedAt?: string;
  appliedResult?: ApplyLifeChangeProposalResponse;
}

export function createOfflineMutationRecord(
  workspaceId: string,
  command: LifeOSCommand,
  snapshotBefore: LifeOSSnapshot,
): OfflineMutationRecord {
  return {
    id: command.id,
    workspaceId,
    command,
    summary: command.interpretation.summary,
    status: "pending",
    enqueuedAt: command.receivedAt,
    attemptCount: 0,
    snapshotBefore,
  };
}

export function offlineChangeSetId(commandId: string): string {
  return `offline:${commandId}`;
}

export function offlineCommandIdFromChangeSet(changeSetId: string): string | undefined {
  return changeSetId.startsWith("offline:") ? changeSetId.slice("offline:".length) || undefined : undefined;
}

export function optimisticOfflineApplyResponse(
  record: OfflineMutationRecord,
): ApplyLifeChangeProposalResponse {
  const intent = record.command.intent;
  const id = targetId(intent);
  return {
    status: "applied",
    proposalId: `offline-proposal:${record.id}`,
    changeSetId: offlineChangeSetId(record.id),
    appliedAt: record.command.receivedAt,
    revision: 0,
    entityIds: id ? [id] : [],
    summary: `${record.summary} Saved offline and waiting to sync.`,
  };
}

export function isTransientOfflineMutationError(error: unknown): boolean {
  if (error instanceof LifeChangeRequestError) {
    if (error.status === undefined) return true;
    return error.status === 408
      || error.status === 425
      || error.status === 429
      || error.status === 500
      || (error.status >= 502 && error.status <= 504)
      // Cloudflare origin/edge outages should not permanently fail offline edits.
      || (error.status >= 520 && error.status <= 524);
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

function targetId(intent: AtomicLifeOSIntent): string | undefined {
  if ("entityId" in intent) return intent.entityId;
  if ("taskId" in intent) return intent.taskId;
  if ("routineId" in intent) return intent.routineId;
  return "workSessionId" in intent ? intent.workSessionId : undefined;
}

/** A rejected change can wait for days. Sending it again must not undo what was done since. */
export function isSupersededOfflineMutation(server: LifeOSSnapshot, record: OfflineMutationRecord): boolean {
  const id = targetId(record.command.intent);
  if (!id) return false;
  const current = [...server.events, ...server.tasks, ...server.routines, ...server.workSessions].find((item) => item.id === id);
  if (!current) return true;
  // Setting a value it already has leaves updatedAt alone, but is still recorded in the audit trail.
  const touched = [current.updatedAt, ...(current.auditTrail ?? []).map((entry) => entry.at)].map((at) => Date.parse(at));
  return Math.max(...touched) > Date.parse(record.enqueuedAt);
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

  if (intent.kind === "set_chore_done") {
    const { task, added, removed } = applyChoreDone(requireTask(snapshot, intent.taskId), snapshot.tasks, intent, at);
    const changed = { ...snapshot, tasks: [...snapshot.tasks.map((item) => item.id === task.id ? task : item), ...(added ? [added] : [])] };
    return removed ? removeTaskFromSnapshot(changed, removed.id) : changed;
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
    const updated = skipWorkSessionEntity(session, at, intent.reason);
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
