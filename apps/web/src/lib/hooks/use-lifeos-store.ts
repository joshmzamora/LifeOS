"use client";

/**
 * Entity store, cached snapshots and offline queue; never lose unacknowledged changes or overwrite newer remote state.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */

import type {
  ApplyLifeChangeProposalResponse,
  AtomicLifeOSIntent,
  LifeChangeProposal,
  LifeOSCommand,
  UndoChangeSetResponse,
} from "@lifeos/commands";
import type { EntityType, LifeOSSnapshot } from "@lifeos/core";
import type { SchedulerWindow } from "@lifeos/scheduler";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createManualCommand,
  LifeChangeRequestError,
  requestApplyLifeChangeProposal,
  requestManualProposal,
  requestLifeChangeProposal,
  requestTaskProposal,
  requestUndoChangeSet,
} from "@/lib/commands/life-change-client";
import type { EventInput, TaskInput } from "@/lib/items/item-operations";
import {
  OFFLINE_MUTATION_DISCARD_FAILED_EVENT,
  OFFLINE_MUTATION_RETRY_EVENT,
  publishOfflineMutationStatus,
} from "@/lib/offline/offline-mutation-events";
import {
  createOfflineMutationRecord,
  isSupersededOfflineMutation,
  isTransientOfflineMutationError,
  offlineCommandIdFromChangeSet,
  optimisticOfflineApplyResponse,
  projectOfflineMutation,
  projectPendingOfflineMutations,
  type OfflineMutationRecord,
} from "@/lib/offline/offline-mutation-queue";
import { projectSnapshotAfterOfflineRollback } from "@/lib/offline/offline-mutation-rollback";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { planningRulesForPreferences } from "@/lib/preferences/preferences";
import { planningWindowForDate } from "@/lib/planning/planning-window";
import type { RoutineInput } from "@/lib/routines/routine-operations";
import {
  pruneSyncedOfflineMutations,
  readCachedSnapshot,
  readOfflineMutations,
  removeFailedOfflineMutations,
  removeOfflineMutation,
  writeCachedSnapshot,
  writeOfflineMutation,
} from "@/lib/storage/indexed-db-snapshot-cache";
import { getWorkspaceId } from "@/lib/storage/workspace";
import { onLeavingWorkspace } from "@/lib/storage/unsent-changes";
import { countUse } from "@/lib/stats/count";
import { choreDoneIntent } from "@/lib/todos/finish-chore";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";

interface LifeOSStore {
  data: LifeOSSnapshot;
  loading: boolean;
  connection: "online" | "cached" | "unavailable";
  error: string | null;
  pendingMutationCount: number;
  failedMutationCount: number;
  syncingMutations: boolean;
  /** What the first unsaved change was, such as "Pause this routine." */
  failedMutationSummary: string | null;
  refresh(): Promise<LifeOSSnapshot | undefined>;
  syncOfflineMutations(): Promise<void>;
  retryFailedOfflineMutations(): Promise<void>;
  discardFailedOfflineMutations(): Promise<void>;
  proposeEvent(input: NewEventInput, eventId?: string): Promise<LifeChangeProposal>;
  proposeCommand(command: LifeOSCommand): Promise<LifeChangeProposal>;
  proposeTask(
    input: NewTaskInput,
    requestedOutcome: "capture" | "capture_and_schedule",
    selectedDate: Date,
    preferences: LifeOSPreferences,
  ): Promise<LifeChangeProposal>;
  proposeTaskUpdate(id: string, input: NewTaskInput): Promise<LifeChangeProposal>;
  proposeRoutine(input: NewRoutineInput, routineId?: string): Promise<LifeChangeProposal>;
  proposeReplan(date: Date, preferences: LifeOSPreferences, notBefore?: string): Promise<LifeChangeProposal>;
  applyLifeChangeProposal(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  undoChangeSet(changeSetId: string): Promise<UndoChangeSetResponse>;
  deleteEvent(id: string): Promise<ApplyLifeChangeProposalResponse>;
  deleteTask(id: string): Promise<ApplyLifeChangeProposalResponse>;
  startWorkSession(id: string): Promise<ApplyLifeChangeProposalResponse>;
  completeWorkSession(id: string): Promise<ApplyLifeChangeProposalResponse>;
  skipWorkSession(id: string): Promise<ApplyLifeChangeProposalResponse>;
  proposeDeferWorkSession(
    id: string,
    window: SchedulerWindow,
    preferences: LifeOSPreferences,
    notBefore?: string,
  ): Promise<LifeChangeProposal>;
  setChoreDone(id: string, done: boolean): Promise<ApplyLifeChangeProposalResponse>;
  setRoutineActive(id: string, active: boolean): Promise<ApplyLifeChangeProposalResponse>;
  deleteRoutine(id: string): Promise<ApplyLifeChangeProposalResponse>;
}

export type NewEventInput = EventInput;
export type NewTaskInput = TaskInput;
export type NewRoutineInput = RoutineInput;

const SYNCED_MUTATION_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;
const WORKSPACE_SNAPSHOT_CHANGE_EVENT = "lifeos:workspace-snapshot-change";
const MANUAL_CLASS_TITLES_CHANGE_EVENT = "lifeos:calendar-class-titles-change";

type WorkspaceSnapshotChangeDetail = {
  source: object;
  snapshot: LifeOSSnapshot;
  connection: LifeOSStore["connection"];
};

function mutationErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : "Pod could not sync this saved change.";
}

function isStaleProposal(error: unknown): boolean {
  return error instanceof LifeChangeRequestError && error.code === "stale_proposal";
}

/** Prepares and applies one change. Another screen or device can save between the two
 * requests; the server then prepares the same command again from the newer workspace. */
async function sendCommand(command: LifeOSCommand, workspaceId: string): Promise<ApplyLifeChangeProposalResponse> {
  for (let attemptsLeft = 2; ; attemptsLeft -= 1) {
    try {
      const proposal = await requestLifeChangeProposal(command, { workspaceId });
      return await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
    } catch (sendError) {
      if (attemptsLeft === 0 || !isStaleProposal(sendError)) throw sendError;
    }
  }
}

/** Sends a rejected change again unless the item was changed since, in which case it returns null.
 * A clash means something was saved a moment ago, so it checks again before every attempt. */
async function retryRejected(
  record: OfflineMutationRecord,
  workspaceId: string,
  repository: WorkerLifeOSRepository,
): Promise<ApplyLifeChangeProposalResponse | null> {
  for (let attemptsLeft = 2; ; attemptsLeft -= 1) {
    const server = await repository.getSnapshot();
    if (repository.lastReadSource !== "worker") throw new TypeError("Pod can’t reach your workspace.");
    if (isSupersededOfflineMutation(server, record)) return null;
    try {
      const proposal = await requestLifeChangeProposal(record.command, { workspaceId });
      return await requestApplyLifeChangeProposal(proposal.id, { workspaceId });
    } catch (sendError) {
      if (attemptsLeft === 0 || !isStaleProposal(sendError)) throw sendError;
    }
  }
}

export function useLifeOSStore({ refreshVisibleCalendar = false } = {}): LifeOSStore {
  const repository = useRef<WorkerLifeOSRepository | null>(null);
  const storeToken = useRef<object>({});
  const dataRef = useRef<LifeOSSnapshot>(EMPTY_SNAPSHOT);
  /** Set with the data itself, so whoever still waits on a slower read can tell it is too late. */
  const hasData = useRef(false);
  const syncInFlight = useRef<Promise<void> | null>(null);
  const retryInFlight = useRef<Promise<void> | null>(null);
  const refreshInFlight = useRef<Promise<LifeOSSnapshot | undefined> | null>(null);
  // Counts saved changes. A read that started before one must not be shown after it.
  const savedChanges = useRef(0);
  const hasWaitingMutations = useRef(false);
  // A durable queue write can happen while an IndexedDB read is in flight.
  // Only share reads from the same queue version.
  const offlineQueueVersion = useRef(0);
  const offlineStateInFlight = useRef(new Map<string, {
    version: number;
    pending: Promise<OfflineMutationRecord[]>;
  }>());
  const [data, setData] = useState<LifeOSSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState<LifeOSStore["connection"]>("online");
  const [error, setError] = useState<string | null>(null);
  const [offlineMutations, setOfflineMutations] = useState<OfflineMutationRecord[]>([]);
  const [syncingMutations, setSyncingMutations] = useState(false);

  const commitData = useCallback((snapshot: LifeOSSnapshot) => {
    hasData.current = true;
    dataRef.current = snapshot;
    setData(snapshot);
  }, []);

  const publishSnapshot = useCallback((nextConnection: LifeOSStore["connection"]) => {
    window.dispatchEvent(new CustomEvent<WorkspaceSnapshotChangeDetail>(WORKSPACE_SNAPSHOT_CHANGE_EVENT, {
      detail: { source: storeToken.current, snapshot: dataRef.current, connection: nextConnection },
    }));
  }, []);

  const publishRefreshedSnapshot = useCallback((snapshot: LifeOSSnapshot | undefined) => {
    if (!snapshot) return;
    publishSnapshot(repository.current?.lastReadSource === "cache" ? "cached" : "online");
  }, [publishSnapshot]);

  const loadOfflineMutationState = useCallback(function loadOfflineMutationState(workspaceId: string): Promise<OfflineMutationRecord[]> {
    const version = offlineQueueVersion.current;
    const existing = offlineStateInFlight.current.get(workspaceId);
    if (existing?.version === version) return existing.pending;
    // Cache only while loading and only while writes have not invalidated it.
    const pending = (async () => {
      let records: OfflineMutationRecord[];
      try {
        const syncedBefore = new Date(Date.now() - SYNCED_MUTATION_RETENTION_MS).toISOString();
        await pruneSyncedOfflineMutations(workspaceId, syncedBefore);
        records = await readOfflineMutations(workspaceId);
      } catch {
        records = [];
      }
      // An in-flight read can return an older snapshot than an offline write
      // which completed while IndexedDB was processing the original request.
      if (offlineQueueVersion.current !== version) return loadOfflineMutationState(workspaceId);
      hasWaitingMutations.current = records.some((record) => record.status === "pending");
      setOfflineMutations(records);
      return records;
    })();
    offlineStateInFlight.current.set(workspaceId, { version, pending });
    void pending.finally(() => {
      if (offlineStateInFlight.current.get(workspaceId)?.pending === pending) {
        offlineStateInFlight.current.delete(workspaceId);
      }
    });
    return pending;
  }, []);

  const refresh = useCallback(async (): Promise<LifeOSSnapshot | undefined> => {
    if (refreshInFlight.current) return refreshInFlight.current;
    if (!repository.current) return EMPTY_SNAPSHOT;
    // Startup, pageshow and shared-To-Do events can all request the same
    // workspace snapshot before the first request settles. Share that read
    // without suppressing a later refresh after it finishes.
    const pending = (async (): Promise<LifeOSSnapshot | undefined> => {
      const workspaceId = getWorkspaceId();
      try {
        let seen: number;
        let snapshot: LifeOSSnapshot;
        do {
          seen = savedChanges.current;
          snapshot = await repository.current!.getSnapshot();
        } while (seen !== savedChanges.current);
        const queued = await loadOfflineMutationState(workspaceId);
        const projected = projectPendingOfflineMutations(snapshot, queued);
        commitData(projected);
        setConnection(repository.current!.lastReadSource === "cache" ? "cached" : "online");
        setError(null);
        return projected;
      } catch {
        await loadOfflineMutationState(workspaceId);
        setConnection("unavailable");
        setError("Pod can’t reach your workspace yet. Check your connection and try again.");
        return undefined;
      }
    })();
    refreshInFlight.current = pending;
    try {
      return await pending;
    } finally {
      if (refreshInFlight.current === pending) refreshInFlight.current = null;
    }
  }, [commitData, loadOfflineMutationState]);

  const refreshAfterChange = useCallback(() => {
    savedChanges.current += 1;
    return refresh();
  }, [refresh]);

  const syncOfflineMutationsInternal = useCallback(async (retryFailed: boolean) => {
    if (syncInFlight.current) return syncInFlight.current;
    const workspaceId = getWorkspaceId();
    const run = (async () => {
      setSyncingMutations(true);
      try {
        const queued = await readOfflineMutations(workspaceId);
        for (const record of queued) {
          if (record.status === "synced") continue;
          if (record.status === "failed" && !retryFailed) continue;
          try {
            const result = record.status === "failed"
              ? await retryRejected(record, workspaceId, repository.current!)
              : await sendCommand(record.command, workspaceId);
            if (!result) {
              await removeOfflineMutation(record.id);
              offlineQueueVersion.current += 1;
              continue;
            }
            const syncedAt = new Date().toISOString();
            await writeOfflineMutation({
              ...record,
              status: "synced",
              attemptCount: record.attemptCount + 1,
              lastAttemptAt: syncedAt,
              lastError: undefined,
              syncedAt,
              appliedResult: result,
            });
            offlineQueueVersion.current += 1;
          } catch (syncError) {
            if (record.command.intent.kind === "delete_entity"
              && syncError instanceof LifeChangeRequestError && syncError.code === "entity_not_found") {
              // Another device already deleted it.
              await removeOfflineMutation(record.id);
              offlineQueueVersion.current += 1;
              continue;
            }
            // A clash with newer edits is not a rejection: keep the change waiting.
            const transient = isTransientOfflineMutationError(syncError) || isStaleProposal(syncError);
            await writeOfflineMutation({
              ...record,
              // Only Retry may send a rejected change, because it first checks for newer edits.
              status: transient && record.status === "pending" ? "pending" : "failed",
              attemptCount: record.attemptCount + 1,
              lastAttemptAt: new Date().toISOString(),
              lastError: mutationErrorMessage(syncError),
            });
            offlineQueueVersion.current += 1;
            if (transient) break;
          }
        }
      } finally {
        await loadOfflineMutationState(workspaceId);
        publishRefreshedSnapshot(await refreshAfterChange());
        setSyncingMutations(false);
      }
    })();
    syncInFlight.current = run.finally(() => {
      syncInFlight.current = null;
    });
    return syncInFlight.current;
  }, [loadOfflineMutationState, publishRefreshedSnapshot, refreshAfterChange]);

  const syncOfflineMutations = useCallback(
    () => syncOfflineMutationsInternal(false),
    [syncOfflineMutationsInternal],
  );

  const retryFailedOfflineMutations = useCallback(() => {
    const retry = syncOfflineMutationsInternal(true).catch(() => undefined).finally(() => {
      if (retryInFlight.current === retry) retryInFlight.current = null;
    });
    retryInFlight.current = retry;
    return retry;
  }, [syncOfflineMutationsInternal]);

  const discardFailedOfflineMutations = useCallback(async () => {
    const workspaceId = getWorkspaceId();
    // Once a refresh succeeds the screen shows the saved value, so only the records are left
    // to drop. The bar offers Discard only while connected.
    await removeFailedOfflineMutations(workspaceId);
    offlineQueueVersion.current += 1;
    await loadOfflineMutationState(workspaceId);
    if (navigator.onLine) publishRefreshedSnapshot(await refresh());
  }, [loadOfflineMutationState, publishRefreshedSnapshot, refresh]);

  useEffect(() => onLeavingWorkspace(async () => {
    // A rejected change counts too: only this workspace can still show and retry it.
    const waiting = async () => (await readOfflineMutations(getWorkspaceId())).some((record) => record.status !== "synced");
    if (await waiting()) await syncOfflineMutations();
    return !await waiting();
  }), [syncOfflineMutations]);

  useEffect(() => {
    publishOfflineMutationStatus(offlineMutations, syncingMutations);
  }, [offlineMutations, syncingMutations]);

  useEffect(() => {
    const retry = () => { void retryFailedOfflineMutations(); };
    const discard = () => { void discardFailedOfflineMutations(); };
    window.addEventListener(OFFLINE_MUTATION_RETRY_EVENT, retry);
    window.addEventListener(OFFLINE_MUTATION_DISCARD_FAILED_EVENT, discard);
    return () => {
      window.removeEventListener(OFFLINE_MUTATION_RETRY_EVENT, retry);
      window.removeEventListener(OFFLINE_MUTATION_DISCARD_FAILED_EVENT, discard);
    };
  }, [discardFailedOfflineMutations, retryFailedOfflineMutations]);

  useEffect(() => {
    const syncStoreSnapshot = (event: Event) => {
      const detail = (event as CustomEvent<WorkspaceSnapshotChangeDetail>).detail;
      if (!detail || detail.source === storeToken.current) return;
      savedChanges.current += 1;
      commitData(detail.snapshot);
      setLoading(false);
      setConnection(detail.connection);
      setError(null);
      // The other screen may also have queued or failed an offline change.
      offlineQueueVersion.current += 1;
      void loadOfflineMutationState(getWorkspaceId());
    };
    window.addEventListener(WORKSPACE_SNAPSHOT_CHANGE_EVENT, syncStoreSnapshot);
    return () => window.removeEventListener(WORKSPACE_SNAPSHOT_CHANGE_EVENT, syncStoreSnapshot);
  }, [commitData, loadOfflineMutationState]);

  useEffect(() => {
    repository.current = new WorkerLifeOSRepository();
    let bootstrapping = true;
    const initialFrame = window.requestAnimationFrame(() => {
      let remoteState: "pending" | "success" | "failed" = "pending";
      let hasPendingOfflineChanges = false;
      const remote = refresh().then((snapshot) => {
        remoteState = snapshot ? "success" : "failed";
        return snapshot;
      });
      void Promise.all([
        readCachedSnapshot(getWorkspaceId()).catch(() => null),
        loadOfflineMutationState(getWorkspaceId()),
      ]).then(([cached, queued]) => {
        hasPendingOfflineChanges = queued.some((record) => record.status === "pending");
        // The saved copy only fills an empty screen. The Worker's answer waits for the same queue
        // read, so it can be shown a moment before this runs, and nothing would refresh it again.
        if (!cached || hasData.current) return;
        commitData(projectPendingOfflineMutations(cached, queued));
        // A cached first paint while the origin is still responding is not an
        // offline failure. Avoid flashing the banner and shifting every view.
        if (remoteState === "failed" || navigator.onLine === false) setConnection("cached");
        setError(null);
        setLoading(false);
      }).finally(() => remote.finally(() => {
        bootstrapping = false;
        setLoading(false);
        // An empty offline queue does not need a second network snapshot
        // immediately after the one requested above.
        if (navigator.onLine && hasPendingOfflineChanges) void syncOfflineMutations();
      }));
    });

    let resumeTimer: number | undefined;
    const requestResumeRefresh = () => {
      // pageshow and initial To Do socket snapshots can fire during hydration.
      // The initial remote read is already doing their work.
      if (bootstrapping || document.visibilityState !== "visible") return;
      if (resumeTimer !== undefined) window.clearTimeout(resumeTimer);
      resumeTimer = window.setTimeout(() => {
        resumeTimer = undefined;
        if (navigator.onLine) void syncOfflineMutations();
        else void refresh();
      }, 120);
    };
    const reconnect = () => { void syncOfflineMutations(); };

    window.addEventListener("lifeos:tasks-synced", requestResumeRefresh);
    // The shell owns one timer. Secondary stores receive its published snapshot.
    const backgroundRefresh = refreshVisibleCalendar ? window.setInterval(() => {
      if (navigator.onLine && document.visibilityState === "visible" && !bootstrapping) {
        if (hasWaitingMutations.current) void syncOfflineMutations();
        else void refresh().then(publishRefreshedSnapshot);
      }
    }, 60_000) : undefined;
    window.addEventListener("online", reconnect);
    // Losing the connection shows at once, not at the next time the app comes back.
    window.addEventListener("offline", requestResumeRefresh);
    window.addEventListener("pageshow", requestResumeRefresh);
    document.addEventListener("visibilitychange", requestResumeRefresh);
    return () => {
      window.clearInterval(backgroundRefresh);
      window.cancelAnimationFrame(initialFrame);
      if (resumeTimer !== undefined) window.clearTimeout(resumeTimer);
      window.removeEventListener("lifeos:tasks-synced", requestResumeRefresh);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", requestResumeRefresh);
      window.removeEventListener("pageshow", requestResumeRefresh);
      document.removeEventListener("visibilitychange", requestResumeRefresh);
    };
  }, [commitData, loadOfflineMutationState, publishRefreshedSnapshot, refresh, refreshVisibleCalendar, syncOfflineMutations]);

  const proposeEvent = useCallback((input: NewEventInput, eventId?: string) => {
    const intent: AtomicLifeOSIntent = eventId
      ? { kind: "update_event", eventId, patch: input }
      : { kind: "create_event", event: input };
    return requestManualProposal(
      intent,
      eventId ? `Update “${input.title}”.` : `Add “${input.title}” to the calendar.`,
    );
  }, []);

  const proposeCommand = useCallback((command: LifeOSCommand) => requestLifeChangeProposal(command), []);

  const proposeTask = useCallback((
    input: NewTaskInput,
    requestedOutcome: "capture" | "capture_and_schedule",
    selectedDate: Date,
    preferences: LifeOSPreferences,
  ) => requestTaskProposal(input, requestedOutcome, selectedDate, preferences), []);

  const proposeTaskUpdate = useCallback((id: string, input: NewTaskInput) =>
    requestManualProposal(
      { kind: "update_task", taskId: id, patch: input },
      `Update “${input.title}”.`,
    ), []);

  const proposeRoutine = useCallback((input: NewRoutineInput, routineId?: string) =>
    requestManualProposal(
      routineId
        ? { kind: "update_routine", routineId, patch: input }
        : { kind: "create_routine", routine: input },
      routineId ? `Update routine “${input.title}”.` : `Add routine “${input.title}”.`,
    ), []);

  const proposeReplan = useCallback((date: Date, preferences: LifeOSPreferences, notBefore?: string) => {
    const window = planningWindowForDate(date);
    if (notBefore && Date.parse(notBefore) > Date.parse(window.start)) window.start = notBefore;
    return requestManualProposal(
      {
        kind: "replan_schedule",
        window,
        rules: planningRulesForPreferences(preferences),
      },
      `Replan ${date.toLocaleDateString(undefined, { month: "long", day: "numeric" })}.`,
    );
  }, []);

  const applyLifeChangeProposal = useCallback(async (proposalId: string) => {
    const result = await requestApplyLifeChangeProposal(proposalId);
    publishRefreshedSnapshot(await refreshAfterChange());
    return result;
  }, [publishRefreshedSnapshot, refreshAfterChange]);

  const undoChangeSet = useCallback(async (changeSetId: string): Promise<UndoChangeSetResponse> => {
    const offlineCommandId = offlineCommandIdFromChangeSet(changeSetId);
    if (!offlineCommandId) {
      const result = await requestUndoChangeSet(changeSetId);
      publishRefreshedSnapshot(await refreshAfterChange());
      return result;
    }

    const workspaceId = getWorkspaceId();
    const queued = await readOfflineMutations(workspaceId);
    const record = queued.find((item) => item.id === offlineCommandId);
    if (!record) throw new Error("That offline change is no longer available to undo.");

    if (record.status === "synced" && record.appliedResult) {
      const result = await requestUndoChangeSet(record.appliedResult.changeSetId, { workspaceId });
      await removeOfflineMutation(record.id);
      offlineQueueVersion.current += 1;
      publishRefreshedSnapshot(await refreshAfterChange());
      return result;
    }

    await removeOfflineMutation(record.id);
    offlineQueueVersion.current += 1;
    const remaining = (await readOfflineMutations(workspaceId)).filter((item) => item.id !== record.id);
    const restored = projectSnapshotAfterOfflineRollback(record, remaining);
    commitData(restored);
    try {
      await writeCachedSnapshot(workspaceId, restored);
    } catch {
      // In-memory rollback remains useful when persistent browser storage is denied.
    }
    await loadOfflineMutationState(workspaceId);
    publishSnapshot("cached");
    return {
      status: "undone",
      changeSetId,
      proposalId: `offline-proposal:${record.id}`,
      undoneAt: new Date().toISOString(),
      revision: 0,
      summary: `${record.summary} Undone before sync.`,
    };
  }, [commitData, loadOfflineMutationState, publishRefreshedSnapshot, publishSnapshot, refreshAfterChange]);

  const enqueueRoutineMutation = useCallback(async (
    command: LifeOSCommand,
  ): Promise<ApplyLifeChangeProposalResponse> => {
    const workspaceId = getWorkspaceId();
    const snapshotBefore = dataRef.current;
    const projected = projectOfflineMutation(snapshotBefore, command.intent, command.receivedAt);
    const record = createOfflineMutationRecord(workspaceId, command, snapshotBefore);
    await writeOfflineMutation(record);
    offlineQueueVersion.current += 1;
    commitData(projected);
    try {
      await writeCachedSnapshot(workspaceId, projected);
    } catch {
      // The durable queue is authoritative for pending writes even if snapshot caching is denied.
    }
    await loadOfflineMutationState(workspaceId);
    setConnection("cached");
    setError(null);
    publishSnapshot("cached");
    return optimisticOfflineApplyResponse(record);
  }, [commitData, loadOfflineMutationState, publishSnapshot]);

  const executeRoutineMutation = useCallback(async (
    intent: AtomicLifeOSIntent,
    summary: string,
  ): Promise<ApplyLifeChangeProposalResponse> => {
    const command = createManualCommand(intent, summary);
    if (!navigator.onLine) return enqueueRoutineMutation(command);
    // A tap during Retry is newer than what Retry is sending, so it goes after it.
    await retryInFlight.current;
    // Changes apply in the order they were made. Send the waiting ones first, and
    // join the queue if they still cannot be sent.
    if (hasWaitingMutations.current) {
      await syncOfflineMutations();
      if (hasWaitingMutations.current) return enqueueRoutineMutation(command);
    }
    try {
      const result = await sendCommand(command, getWorkspaceId());
      publishRefreshedSnapshot(await refreshAfterChange());
      return result;
    } catch (mutationError) {
      if (!isTransientOfflineMutationError(mutationError)) throw mutationError;
      return enqueueRoutineMutation(command);
    }
  }, [enqueueRoutineMutation, publishRefreshedSnapshot, refreshAfterChange, syncOfflineMutations]);

  const deleteEntity = useCallback(async (entityType: EntityType, id: string) => {
    return executeRoutineMutation(
      { kind: "delete_entity", entityType, entityId: id },
      `Delete this ${entityType}.`,
    );
  }, [executeRoutineMutation]);

  const deleteEvent = useCallback(async (id: string) => {
    const title = dataRef.current.events.find((event) => event.id === id)?.title;
    const result = await deleteEntity("event", id);
    if (title) {
      window.dispatchEvent(new CustomEvent(MANUAL_CLASS_TITLES_CHANGE_EVENT, {
        detail: { type: "delete", title },
      }));
    }
    return result;
  }, [deleteEntity]);
  const deleteTask = useCallback((id: string) => deleteEntity("task", id), [deleteEntity]);
  const deleteRoutine = useCallback((id: string) => deleteEntity("routine", id), [deleteEntity]);

  const startWorkSession = useCallback((id: string) => executeRoutineMutation(
    { kind: "start_work_session", workSessionId: id },
    "Start this work session now.",
  ), [executeRoutineMutation]);

  const completeWorkSession = useCallback((id: string) => executeRoutineMutation(
    { kind: "complete_work_session", workSessionId: id },
    "Complete this work session.",
  ), [executeRoutineMutation]);

  const skipWorkSession = useCallback((id: string, reason?: string) => executeRoutineMutation(
    { kind: "skip_work_session", workSessionId: id, ...(reason ? { reason } : {}) },
    "Skip this work session.",
  ), [executeRoutineMutation]);

  const proposeDeferWorkSession = useCallback((
    id: string,
    window: SchedulerWindow,
    preferences: LifeOSPreferences,
    notBefore?: string,
  ) => requestManualProposal(
    {
      kind: "defer_work_session",
      workSessionId: id,
      window,
      rules: planningRulesForPreferences(preferences),
      ...(notBefore ? { notBefore } : {}),
    },
    "Move this work session to a valid later time.",
  ), []);

  /** `done` is what the tapped row asked for. Flipping whatever is saved by now could undo another device's work. */
  const setChoreDone = useCallback((id: string, done: boolean) => {
    const task = dataRef.current.tasks.find((item) => item.id === id);
    if (!task) return Promise.reject(new Error("That chore no longer exists. Pod refreshed your list."));
    if (done) countUse("chore-done");
    return executeRoutineMutation(choreDoneIntent(task, done), done ? `Check off “${task.title}”.` : `Reopen “${task.title}”.`);
  }, [executeRoutineMutation]);

  const setRoutineActive = useCallback((id: string, active: boolean) => executeRoutineMutation(
    { kind: "set_routine_active", routineId: id, active },
    active ? "Activate this routine." : "Pause this routine.",
  ), [executeRoutineMutation]);

  const pendingMutationCount = offlineMutations.filter((item) => item.status === "pending").length;
  const failedMutations = offlineMutations.filter((item) => item.status === "failed");

  return {
    data,
    loading,
    connection,
    error,
    pendingMutationCount,
    failedMutationCount: failedMutations.length,
    syncingMutations,
    failedMutationSummary: failedMutations[0]?.summary ?? null,
    refresh,
    syncOfflineMutations,
    retryFailedOfflineMutations,
    discardFailedOfflineMutations,
    proposeEvent,
    proposeCommand,
    proposeTask,
    proposeTaskUpdate,
    proposeRoutine,
    proposeReplan,
    applyLifeChangeProposal,
    undoChangeSet,
    deleteEvent,
    deleteTask,
    startWorkSession,
    completeWorkSession,
    skipWorkSession,
    proposeDeferWorkSession,
    setChoreDone,
    setRoutineActive,
    deleteRoutine,
  };
}
