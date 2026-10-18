import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { getWorkspaceId, WORKSPACE_HEADER } from "./workspace";

export const PERSONAL_STATE_NAMESPACES = ["gym", "academics", "preferences", "todos", "trackers", "upcoming"] as const;
export type PersonalStateNamespace = typeof PERSONAL_STATE_NAMESPACES[number];

export interface PersonalStateEnvelope<T = unknown> {
  namespace: PersonalStateNamespace;
  payload: T;
  revision: number;
  updatedAt: string;
}

interface CachedPersonalState {
  namespace: PersonalStateNamespace;
  payload: unknown;
  fingerprint: string;
  revision: number;
  dirty: boolean;
}

interface WorkspaceCachedPersonalState extends CachedPersonalState {
  id: string;
  workspaceId: string;
}

export interface PersonalStateConflict {
  id: string;
  namespace: PersonalStateNamespace;
  payload: unknown;
  revision: number;
  updatedAt: string;
  detectedAt: string;
}

interface WorkspacePersonalStateConflict extends PersonalStateConflict {
  workspaceId: string;
}

interface PersonalStateDB extends DBSchema {
  // Legacy v1 stores remain intact so the upgrade does not destroy cached data.
  states: {
    key: PersonalStateNamespace;
    value: CachedPersonalState;
  };
  conflicts: {
    key: string;
    value: PersonalStateConflict;
    indexes: { "by-namespace": PersonalStateNamespace };
  };
  workspaceStates: {
    key: string;
    value: WorkspaceCachedPersonalState;
    indexes: { "by-workspace": string };
  };
  workspaceConflicts: {
    key: string;
    value: WorkspacePersonalStateConflict;
    indexes: { "by-workspace": string };
  };
}

let databasePromise: Promise<IDBPDatabase<PersonalStateDB>> | null = null;
const pendingFlushes = new Map<string, number>();

function stateId(workspaceId: string, namespace: PersonalStateNamespace): string {
  return `${workspaceId}:${namespace}`;
}

function database(): Promise<IDBPDatabase<PersonalStateDB>> {
  databasePromise ??= openDB<PersonalStateDB>("lifeos-personal-state", 2, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("states")) db.createObjectStore("states", { keyPath: "namespace" });
      if (!db.objectStoreNames.contains("conflicts")) {
        const conflicts = db.createObjectStore("conflicts", { keyPath: "id" });
        conflicts.createIndex("by-namespace", "namespace");
      }
      if (!db.objectStoreNames.contains("workspaceStates")) {
        const states = db.createObjectStore("workspaceStates", { keyPath: "id" });
        states.createIndex("by-workspace", "workspaceId");
      }
      if (!db.objectStoreNames.contains("workspaceConflicts")) {
        const conflicts = db.createObjectStore("workspaceConflicts", { keyPath: "id" });
        conflicts.createIndex("by-workspace", "workspaceId");
      }
    },
  });
  return databasePromise;
}

function fingerprint(payload: unknown): string {
  try {
    return JSON.stringify(payload) ?? "null";
  } catch {
    return "null";
  }
}

function headers(workspaceId: string): HeadersInit {
  return {
    "content-type": "application/json",
    [WORKSPACE_HEADER]: workspaceId,
  };
}

async function getRemote(
  workspaceId: string,
  namespace: PersonalStateNamespace,
): Promise<PersonalStateEnvelope | null> {
  const response = await fetch(`/api/personal-state/${encodeURIComponent(namespace)}`, {
    cache: "no-store",
    headers: { [WORKSPACE_HEADER]: workspaceId },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Personal state request failed with ${response.status}`);
  return await response.json() as PersonalStateEnvelope;
}

interface ConflictResponse {
  current?: PersonalStateEnvelope | null;
}

async function putRemote(
  workspaceId: string,
  namespace: PersonalStateNamespace,
  payload: unknown,
  baseRevision: number,
): Promise<PersonalStateEnvelope> {
  const response = await fetch(`/api/personal-state/${encodeURIComponent(namespace)}`, {
    method: "PUT",
    headers: headers(workspaceId),
    body: JSON.stringify({ baseRevision, payload }),
  });
  if (response.status === 409) {
    const body = await response.json() as ConflictResponse;
    const error = new Error("Personal state conflict") as Error & { current?: PersonalStateEnvelope | null };
    error.current = body.current;
    throw error;
  }
  if (!response.ok) throw new Error(`Personal state save failed with ${response.status}`);
  return await response.json() as PersonalStateEnvelope;
}

async function archiveConflict(
  workspaceId: string,
  current: PersonalStateEnvelope,
): Promise<void> {
  const db = await database();
  const detectedAt = new Date().toISOString();
  await db.put("workspaceConflicts", {
    id: `${workspaceId}:${current.namespace}:${current.revision}:${crypto.randomUUID()}`,
    workspaceId,
    namespace: current.namespace,
    payload: current.payload,
    revision: current.revision,
    updatedAt: current.updatedAt,
    detectedAt,
  });
}

async function saveClean(
  workspaceId: string,
  envelope: PersonalStateEnvelope,
): Promise<void> {
  const db = await database();
  await db.put("workspaceStates", {
    id: stateId(workspaceId, envelope.namespace),
    workspaceId,
    namespace: envelope.namespace,
    payload: envelope.payload,
    fingerprint: fingerprint(envelope.payload),
    revision: envelope.revision,
    dirty: false,
  });
}

async function readState(
  workspaceId: string,
  namespace: PersonalStateNamespace,
): Promise<WorkspaceCachedPersonalState | undefined> {
  const db = await database();
  return await db.get("workspaceStates", stateId(workspaceId, namespace));
}

async function flushPersonalStateForWorkspace(
  workspaceId: string,
  namespace: PersonalStateNamespace,
): Promise<"cloud" | "offline"> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  const record = await readState(workspaceId, namespace);
  if (!record?.dirty) return "cloud";

  try {
    const saved = await putRemote(workspaceId, namespace, record.payload, record.revision);
    await saveClean(workspaceId, saved);
    return "cloud";
  } catch (error) {
    const conflict = error as Error & { current?: PersonalStateEnvelope | null };
    if (!conflict.current) return "offline";

    try {
      await archiveConflict(workspaceId, conflict.current);
      const saved = await putRemote(workspaceId, namespace, record.payload, conflict.current.revision);
      await saveClean(workspaceId, saved);
      return "cloud";
    } catch {
      return "offline";
    }
  }
}

export async function flushPersonalState(namespace: PersonalStateNamespace): Promise<"cloud" | "offline"> {
  return await flushPersonalStateForWorkspace(getWorkspaceId(), namespace);
}

function scheduleFlush(workspaceId: string, namespace: PersonalStateNamespace): void {
  const key = stateId(workspaceId, namespace);
  const current = pendingFlushes.get(key);
  if (current !== undefined) window.clearTimeout(current);
  const timer = window.setTimeout(() => {
    pendingFlushes.delete(key);
    void flushPersonalStateForWorkspace(workspaceId, namespace);
  }, 900);
  pendingFlushes.set(key, timer);
}

async function queuePersonalStateSyncForWorkspace(
  workspaceId: string,
  namespace: PersonalStateNamespace,
  payload: unknown,
): Promise<void> {
  const db = await database();
  const id = stateId(workspaceId, namespace);
  const current = await db.get("workspaceStates", id);
  const nextFingerprint = fingerprint(payload);
  if (current && current.fingerprint === nextFingerprint && !current.dirty) return;
  await db.put("workspaceStates", {
    id,
    workspaceId,
    namespace,
    payload,
    fingerprint: nextFingerprint,
    revision: current?.revision ?? 0,
    dirty: true,
  });
  scheduleFlush(workspaceId, namespace);
}

export async function queuePersonalStateSync(
  namespace: PersonalStateNamespace,
  payload: unknown,
): Promise<void> {
  if (typeof window === "undefined") return;
  await queuePersonalStateSyncForWorkspace(getWorkspaceId(), namespace, payload);
}

export interface PersonalStateHydration<T> {
  payload: T;
  source: "local" | "cloud" | "cache";
  changed: boolean;
}

export async function hydratePersonalState<T>(
  namespace: PersonalStateNamespace,
  localPayload: T,
  hasPersistedLocalValue: boolean,
): Promise<PersonalStateHydration<T>> {
  const workspaceId = getWorkspaceId();
  let cached = await readState(workspaceId, namespace);
  const localFingerprint = fingerprint(localPayload);

  // Preserve a compatible v1 cache for the workspace that still has the same
  // local payload. A mismatched legacy record has ambiguous ownership and must
  // never be attached to the current workspace.
  if (!cached) {
    const db = await database();
    const legacy = await db.get("states", namespace);
    if (legacy && legacy.fingerprint === localFingerprint) {
      cached = {
        id: stateId(workspaceId, namespace),
        workspaceId,
        ...legacy,
      };
      await db.put("workspaceStates", cached);
    }
  }

  if (cached?.dirty) {
    await flushPersonalStateForWorkspace(workspaceId, namespace);
    cached = await readState(workspaceId, namespace);
  }

  try {
    const remote = await getRemote(workspaceId, namespace);
    if (!remote) {
      if (namespace === "gym" && !hasPersistedLocalValue) {
        if (cached) return { payload: cached.payload as T, source: "cache", changed: cached.fingerprint !== localFingerprint };
        return { payload: localPayload, source: "local", changed: false };
      }
      if (hasPersistedLocalValue || localPayload !== undefined) {
        await queuePersonalStateSyncForWorkspace(workspaceId, namespace, localPayload);
        await flushPersonalStateForWorkspace(workspaceId, namespace);
      }
      return { payload: localPayload, source: "local", changed: false };
    }

    // If the Gym browser snapshot is missing or corrupt, the Durable Object
    // (or a verified cached copy when offline) wins. A manufactured default
    // must never overwrite a real historical workout.
    if (namespace === "gym" && !hasPersistedLocalValue) {
      await saveClean(workspaceId, remote);
      return {
        payload: remote.payload as T,
        source: "cloud",
        changed: fingerprint(remote.payload) !== localFingerprint,
      };
    }

    if (!cached) {
      await saveClean(workspaceId, remote);
      return {
        payload: remote.payload as T,
        source: "cloud",
        changed: fingerprint(remote.payload) !== localFingerprint,
      };
    }

    if (cached.fingerprint !== localFingerprint) {
      await queuePersonalStateSyncForWorkspace(workspaceId, namespace, localPayload);
      const source = await flushPersonalStateForWorkspace(workspaceId, namespace);
      return { payload: localPayload, source: source === "cloud" ? "cloud" : "local", changed: false };
    }

    if (remote.revision > cached.revision || fingerprint(remote.payload) !== cached.fingerprint) {
      await saveClean(workspaceId, remote);
      return {
        payload: remote.payload as T,
        source: "cloud",
        changed: fingerprint(remote.payload) !== localFingerprint,
      };
    }

    return { payload: localPayload, source: "cloud", changed: false };
  } catch {
    if (cached && !cached.dirty) {
      return {
        payload: cached.payload as T,
        source: "cache",
        changed: cached.fingerprint !== localFingerprint,
      };
    }
    return { payload: localPayload, source: "local", changed: false };
  }
}

export async function listPersonalStateConflicts(
  namespace?: PersonalStateNamespace,
): Promise<PersonalStateConflict[]> {
  const db = await database();
  const workspaceId = getWorkspaceId();
  const conflicts = await db.getAllFromIndex("workspaceConflicts", "by-workspace", workspaceId);
  return conflicts
    .filter((conflict) => !namespace || conflict.namespace === namespace)
    .sort((left, right) => right.detectedAt.localeCompare(left.detectedAt));
}
