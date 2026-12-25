"use client";

/**
 * Profile/workspace-scoped live To Do with local optimistic operations; keep legacy IDs and durable pending queue.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import { profileLocalStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";
import type { Task } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { parseTodoOperation, projectTodo, sameTodoTaskList, shareTodoTaskReferences, type TodoOperation, type TodoSnapshot } from "@/lib/storage/shared-todos";
import { connectSharedTodos } from "@/lib/storage/shared-todos-live";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { LOCK_CHANGED_EVENT } from "@/lib/profile-lock/profile-lock-client";
import { LOCK_ENDED_HEADER, LOCK_NOTICE_HEADER, readLockEnded, readLockNotice, type LockEnded, type LockNotice } from "@/lib/profile-lock/protocol";
import { countUse } from "@/lib/stats/count";
import { onLeavingWorkspace } from "@/lib/storage/unsent-changes";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { TODO_PROFILE_HEADER, activeTodoWorkspaceId, sharedTodoWorkspaceForProfile } from "@/lib/storage/profile-todos-routing";
import {
  TODO_QUEUE_STORAGE_PREFIX,
  hasTodoImportMarker,
  markTodoImported,
  queueTodoOperation,
  readPendingTodoOperations,
  readTodoSnapshotCache,
  removeQueuedTodoOperation,
  writeTodoSnapshotCache,
} from "@/lib/todos/todo-local-store";

interface TodoSyncScope {
  workspaceId: string;
  sourceWorkspaceId: string;
  profileId: string;
}

let lastQueuedAt = 0;

/** Changes are sent in this order, so a new one must follow everything already waiting,
 * even if the clock was set back since or another tab queued it. */
function continueQueue(storage: Storage): void {
  lastQueuedAt = Math.max(lastQueuedAt, readPendingTodoOperations(storage).at(-1)?.queuedAt ?? 0);
}

function nextQueuedAt(): number {
  lastQueuedAt = Math.max(Date.now(), lastQueuedAt + 0.01);
  return lastQueuedAt;
}

function activeTodoSyncScope(storage: Storage): TodoSyncScope {
  const profileId = resolvePersonalProfile(storage)?.id ?? "none";
  const sourceWorkspaceId = activeTodoWorkspaceId(storage, getWorkspaceId());
  return { workspaceId: sharedTodoWorkspaceForProfile(profileId, sourceWorkspaceId), sourceWorkspaceId, profileId };
}

export function useSharedTodos(legacyTasks: Task[]) {
  // Browser storage is resolved lazily. Client components can still be pre-rendered
  // on the server, so never touch window/localStorage during render.
  const storageRef = useRef<Storage | null>(null);
  const scopeRef = useRef<TodoSyncScope | null>(null);
  const getStorage = useCallback(() => {
    storageRef.current ??= profileLocalStorage();
    return storageRef.current;
  }, []);
  const getScope = useCallback(() => {
    scopeRef.current ??= activeTodoSyncScope(getStorage());
    return scopeRef.current;
  }, [getStorage]);
  const base = useRef<TodoSnapshot>({ revision: -1, tasks: [] });
  const syncing = useRef<Promise<void> | null>(null);
  const alive = useRef(true);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [status, setStatus] = useState("Connecting…");
  const channel = useRef<BroadcastChannel | null>(null);
  const renderedTasks = useRef<Task[]>([]);
  const cacheScopeKey = "lifeos.shared-todo-cache-scope.v1";
  const live = useRef(false);
  /** The list needs Face ID and this device isn't signed in. The saved list and queued changes stay. */
  const lockedRef = useRef(false);
  const [locked, setLocked] = useState(false);
  /** A lock that hasn't started yet and that this device didn't ask for. */
  const [lockNotice, setLockNotice] = useState<LockNotice | null>(null);
  /** A lock that was stopped or reset, so nobody goes on trusting it. */
  const [lockEnded, setLockEnded] = useState<LockEnded | null>(null);
  const liveConnection = useRef({ start: () => {}, stop: () => {} });
  const redraw = useCallback(() => {
    if (!alive.current) return;
    const storage = getStorage();
    const next = readPendingTodoOperations(storage).reduce(
      (list, op) => projectTodo(list, op, new Date(op.queuedAt ?? 0).toISOString()),
      base.current.tasks,
    );
    const shared = shareTodoTaskReferences(renderedTasks.current, next);
    if (shared !== renderedTasks.current) {
      renderedTasks.current = shared;
      setTasks(shared);
    }
  }, [getStorage]);

  const sync = useCallback(async () => {
    if (syncing.current) return syncing.current;
    if (!alive.current) return;
    const run = (async () => {
    const storage = getStorage();
    const scope = getScope();
    try {
      for (;;) {
        const op = readPendingTodoOperations(storage)[0];
        const response = await fetch("/api/shared-todos", {
          method: op ? "POST" : "GET",
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
          headers: {
            [WORKSPACE_HEADER]: scope.sourceWorkspaceId,
            [TODO_PROFILE_HEADER]: scope.profileId,
            "content-type": "application/json",
          },
          ...(op ? { body: JSON.stringify(op) } : {}),
        });
        const refused = response.status === 401 && (await response.json().catch(() => null) as { lock?: unknown } | null)?.lock === "on";
        if (alive.current && (refused || response.ok) && lockedRef.current !== refused) {
          lockedRef.current = refused;
          setLocked(refused);
          if (refused) {
            liveConnection.current.stop();
            setLockNotice(null);
            setLockEnded(null);
          } else liveConnection.current.start();
        }
        if (!response.ok) throw new Error(`Sync failed (${response.status}). Changes are saved on this device.`);
        const notice = readLockNotice(response.headers.get(LOCK_NOTICE_HEADER));
        if (alive.current) setLockNotice((current) => current?.startsAt === notice?.startsAt ? current : notice);
        const ended = readLockEnded(response.headers.get(LOCK_ENDED_HEADER));
        if (alive.current) setLockEnded((current) => current?.at === ended?.at ? current : ended);
        const snapshot = await response.json() as TodoSnapshot;
        if (!Array.isArray(snapshot.tasks) || !Number.isSafeInteger(snapshot.revision)) throw new Error("Invalid sync response.");
        if (snapshot.revision >= base.current.revision) {
          const changed = !sameTodoTaskList(base.current.tasks, snapshot.tasks);
          base.current = snapshot;
          if (changed) window.dispatchEvent(new Event("lifeos:tasks-synced"));
        }
        if (op) removeQueuedTodoOperation(storage, op.id);
        try {
          writeTodoSnapshotCache(storage, base.current);
          storage.setItem(cacheScopeKey, scope.workspaceId);
        } catch { /* Queue remains durable. */ }
        redraw();
        if (!op && !readPendingTodoOperations(storage).length) break;
        channel.current?.postMessage("changed");
      }
      if (alive.current) setStatus(readPendingTodoOperations(storage).length ? "Saving…" : "All changes saved");
    } catch {
      if (alive.current && lockedRef.current) setStatus(readPendingTodoOperations(storage).length ? "Saved on this device · Unlock to sync" : "Unlock to sync");
      else if (alive.current) setStatus(readPendingTodoOperations(storage).length ? "Saved on this device · Waiting to sync" : "Offline · Showing saved list");
    } finally {
      syncing.current = null;
    }
    })();
    syncing.current = run;
    return run;
  }, [getScope, getStorage, redraw]);

  const mutate = useCallback(async (kind: TodoOperation["kind"], taskId: string, patch: TodoOperation["patch"], notesParts?: TodoOperation["notesParts"]) => {
    const storage = getStorage();
    continueQueue(storage);
    const op = parseTodoOperation({ id: crypto.randomUUID(), taskId, kind, patch, notesParts, queuedAt: nextQueuedAt() });
    if (!op) throw new Error("Enter a task title under 500 characters.");
    // Persist before acknowledging the edit. Storage failures keep the user's draft intact.
    queueTodoOperation(storage, op);
    if (kind === "create") countUse("task-add");
    redraw();
    setStatus("Saving…");
    void sync();
  }, [getStorage, redraw, sync]);

  useEffect(() => {
    alive.current = true;
    const storage = getStorage();
    const scope = getScope();
    let stopLive: (() => void) | null = null;
    const startLive = () => { stopLive ??= connectSharedTodos(snapshot => {
      if (snapshot.revision < base.current.revision) return;
      const changed = !sameTodoTaskList(base.current.tasks, snapshot.tasks);
      base.current = snapshot;
      if (changed) window.dispatchEvent(new Event("lifeos:tasks-synced"));
      try {
        writeTodoSnapshotCache(storage, snapshot);
        storage.setItem(cacheScopeKey, scope.workspaceId);
      } catch { /* Optional snapshot cache. */ }
      redraw();
      setStatus(readPendingTodoOperations(storage).length ? "Saving…" : "All changes saved");
    }, connected => { live.current = connected; }, scope.sourceWorkspaceId, scope.profileId); };
    liveConnection.current = { start: startLive, stop: () => { stopLive?.(); stopLive = null; } };
    startLive();
    const initialFrame = requestAnimationFrame(() => {
    try {
      const cached = readTodoSnapshotCache(storage);
      if (cached && cached.revision >= base.current.revision) {
        // A pre-restore cache can have a revision higher than the shared server.
        // Keep its offline tasks visible but always accept the first shared snapshot.
        const matching = storage.getItem(cacheScopeKey) === scope.workspaceId;
        base.current = matching || scope.workspaceId === scope.sourceWorkspaceId ? cached : { ...cached, revision: -1 };
      }
      redraw();
    } catch { /* The server can still load a fresh list. */ }
    void sync();
    });
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(`lifeos-todos:${scope.workspaceId}`);
      channel.current.onmessage = () => { void sync(); };
    }
    // A socket can stay open even when an update was missed. Periodically reconcile
    // the authoritative snapshot without waiting for a disconnect or another edit.
    let lastPollAt = Date.now();
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      lastPollAt = Date.now();
      redraw();
      void sync();
    };
    // A sync already on its way was sent before this device signed in, so ask once more after it.
    const onLockChanged = () => { void (syncing.current ?? Promise.resolve()).then(resume); };
    const onStorage = (event: StorageEvent) => { if (profileStorageEventKey(event.key)?.startsWith(TODO_QUEUE_STORAGE_PREFIX)) resume(); };
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || navigator.onLine === false) return;
      // Waiting for a person, not a connection: asking every two seconds wouldn't help.
      if ((!lockedRef.current && (!live.current || readPendingTodoOperations(storage).length)) || Date.now() - lastPollAt >= 60_000) resume();
    }, 2000);
    window.addEventListener("online", resume);
    window.addEventListener("focus", resume);
    window.addEventListener(LOCK_CHANGED_EVENT, onLockChanged);
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", resume);
    return () => {
      alive.current = false;
      liveConnection.current.stop();
      cancelAnimationFrame(initialFrame);
      clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener(LOCK_CHANGED_EVENT, onLockChanged);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", resume);
      channel.current?.close();
      channel.current = null;
    };
  }, [getScope, getStorage, redraw, sync]);

  useEffect(() => {
    const storage = getStorage();
    const migrationFrame = requestAnimationFrame(() => {
      // Insert-only server imports are safe to repeat across devices, and respect tombstones.
      let queued = false;
      continueQueue(storage);
      for (const task of legacyTasks) {
      try {
        if (hasTodoImportMarker(storage, task.id)) continue;
        const op = parseTodoOperation({ id: `import:${task.id}`, taskId: task.id, kind: "import", patch: task, queuedAt: nextQueuedAt() });
        if (!op) continue;
        queueTodoOperation(storage, op);
        queued = true;
        markTodoImported(storage, task.id);
      } catch { setStatus("Could not save migration locally. Free browser storage and retry."); }
    }
    // A calendar refresh can return a new array containing only already-imported
    // tasks. It must not cause an otherwise redundant To Do GET and redraw.
    if (queued) {
      redraw();
      void sync();
    }
    });
    return () => cancelAnimationFrame(migrationFrame);
  }, [getStorage, legacyTasks, redraw, sync]);

  useEffect(() => onLeavingWorkspace(async () => {
    if (readPendingTodoOperations(getStorage()).length) await sync();
    return !readPendingTodoOperations(getStorage()).length;
  }), [getStorage, sync]);

  const flush = useCallback(async () => {
    await sync();
    if (base.current.revision < 0 || readPendingTodoOperations(getStorage()).length) {
      throw new Error("Your task is saved on this device. Reconnect before reserving calendar time.");
    }
  }, [getStorage, sync]);

  return { tasks, status, mutate, retry: sync, flush, locked, lockNotice, lockEnded };
}
