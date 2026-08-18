import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { getWorkspaceId, WORKSPACE_HEADER } from "./workspace";

export const PERSONAL_STATE_NAMESPACES = ["gym", "academics", "preferences"] as const;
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

export interface PersonalStateConflict {
  id: string;
  namespace: PersonalStateNamespace;
  payload: unknown;
  revision: number;
  updatedAt: string;
  detectedAt: string;
}

interface PersonalStateDB extends DBSchema {
  states: {
    key: PersonalStateNamespace;
    value: CachedPersonalState;
  };
  conflicts: {
    key: string;
    value: PersonalStateConflict;
    indexes: { "by-namespace": PersonalStateNamespace };
  };
}

let databasePromise: Promise<IDBPDatabase<PersonalStateDB>> | null = null;
const pendingFlushes = new Map<PersonalStateNamespace, number>();

function database(): Promise<IDBPDatabase<PersonalStateDB>> {
  databasePromise ??= openDB<PersonalStateDB>("lifeos-personal-state", 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("states")) db.createObjectStore("states", { keyPath: "namespace" });
      if (!db.objectStoreNames.contains("conflicts")) {
        const conflicts = db.createObjectStore("conflicts", { keyPath: "id" });
        conflicts.createIndex("by-namespace", "namespace");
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

function headers(): HeadersInit {
  return {
    "content-type": "application/json",
    [WORKSPACE_HEADER]: getWorkspaceId(),
  };
}

async function getRemote(namespace: PersonalStateNamespace): Promise<PersonalStateEnvelope | null> {
  const response = await fetch(`/api/personal-state/${encodeURIComponent(namespace)}`, {
    cache: "no-store",
    headers: { [WORKSPACE_HEADER]: getWorkspaceId() },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Personal state request failed with ${response.status}`);
  return await response.json() as PersonalStateEnvelope;
}

interface ConflictResponse {
  current?: PersonalStateEnvelope | null;
}

async function putRemote(
  namespace: PersonalStateNamespace,
  payload: unknown,
  baseRevision: number,
): Promise<PersonalStateEnvelope> {
  const response = await fetch(`/api/personal-state/${encodeURIComponent(namespace)}`, {
    method: "PUT",
    headers: headers(),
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

async function archiveConflict(current: PersonalStateEnvelope): Promise<void> {
  const db = await database();
  const detectedAt = new Date().toISOString();
  await db.put("conflicts", {
    id: `${current.namespace}:${current.revision}:${crypto.randomUUID()}`,
    namespace: current.namespace,
    payload: current.payload,
    revision: current.revision,
    updatedAt: current.updatedAt,
    detectedAt,
  });
}

async function saveClean(envelope: PersonalStateEnvelope): Promise<void> {
  const db = await database();
  await db.put("states", {
    namespace: envelope.namespace,
    payload: envelope.payload,
    fingerprint: fingerprint(envelope.payload),
    revision: envelope.revision,
    dirty: false,
  });
}

export async function flushPersonalState(namespace: PersonalStateNamespace): Promise<"cloud" | "offline"> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  const db = await database();
  const record = await db.get("states", namespace);
  if (!record?.dirty) return "cloud";

  try {
    const saved = await putRemote(namespace, record.payload, record.revision);
    await saveClean(saved);
    return "cloud";
  } catch (error) {
    const conflict = error as Error & { current?: PersonalStateEnvelope | null };
    if (!conflict.current) return "offline";

    try {
      await archiveConflict(conflict.current);
      const saved = await putRemote(namespace, record.payload, conflict.current.revision);
      await saveClean(saved);
      return "cloud";
    } catch {
      return "offline";
    }
  }
}

function scheduleFlush(namespace: PersonalStateNamespace): void {
  const current = pendingFlushes.get(namespace);
  if (current !== undefined) window.clearTimeout(current);
  const timer = window.setTimeout(() => {
    pendingFlushes.delete(namespace);
    void flushPersonalState(namespace);
  }, 900);
  pendingFlushes.set(namespace, timer);
}

export async function queuePersonalStateSync(
  namespace: PersonalStateNamespace,
  payload: unknown,
): Promise<void> {
  if (typeof window === "undefined") return;
  const db = await database();
  const current = await db.get("states", namespace);
  const nextFingerprint = fingerprint(payload);
  if (current && current.fingerprint === nextFingerprint && !current.dirty) return;
  await db.put("states", {
    namespace,
    payload,
    fingerprint: nextFingerprint,
    revision: current?.revision ?? 0,
    dirty: true,
  });
  scheduleFlush(namespace);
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
  const db = await database();
  let cached = await db.get("states", namespace);
  const localFingerprint = fingerprint(localPayload);

  if (cached?.dirty) {
    await flushPersonalState(namespace);
    cached = await db.get("states", namespace);
  }

  try {
    const remote = await getRemote(namespace);
    if (!remote) {
      if (hasPersistedLocalValue || localPayload !== undefined) {
        await queuePersonalStateSync(namespace, localPayload);
        await flushPersonalState(namespace);
      }
      return { payload: localPayload, source: "local", changed: false };
    }

    if (!cached) {
      await saveClean(remote);
      return {
        payload: remote.payload as T,
        source: "cloud",
        changed: fingerprint(remote.payload) !== localFingerprint,
      };
    }

    if (cached.fingerprint !== localFingerprint) {
      await queuePersonalStateSync(namespace, localPayload);
      const source = await flushPersonalState(namespace);
      return { payload: localPayload, source: source === "cloud" ? "cloud" : "local", changed: false };
    }

    if (remote.revision > cached.revision || fingerprint(remote.payload) !== cached.fingerprint) {
      await saveClean(remote);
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
  const conflicts = namespace
    ? await db.getAllFromIndex("conflicts", "by-namespace", namespace)
    : await db.getAll("conflicts");
  return conflicts.sort((left, right) => right.detectedAt.localeCompare(left.detectedAt));
}
