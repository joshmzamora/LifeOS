import { mountedDeviceLink, profileLocalStorage } from "./profile-storage";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { getWorkspaceId, WORKSPACE_HEADER } from "./workspace";
import { mergeState } from "./merge-state";
import { withLook, type LifeOSPreferences } from "@/lib/preferences/preferences";
import { withLatestCompletions } from "@/lib/trackers/tracker-model";
import { isGymState, loadGymState, mergeGymStates, type GymState } from "@/lib/gym/gym-model";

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
  /** While dirty: the last copy shared with the server, so a conflict can be merged. */
  base?: { payload: unknown };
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

/** A request that never settles would hold up every later sync. Gym history can be megabytes. */
const REQUEST_TIMEOUT_MS = 30_000;

let databasePromise: Promise<IDBPDatabase<PersonalStateDB>> | null = null;
const pendingFlushes = new Map<string, number>();
const inFlightFlushes = new Map<string, Promise<"cloud" | "offline">>();
/** The last merge sent per state, and the local copy that went into it. If its reply is lost, that
 * copy, not the older base, is what this device last shared. */
const sentMerges = new Map<string, { fingerprint: string; payload: unknown }>();
/** Recent unconfirmed payloads per state. The server may have saved one even if its reply was lost. */
const unconfirmedUploads = new Map<string, string[]>();

function stateId(workspaceId: string, namespace: PersonalStateNamespace): string {
  return `${workspaceId}:${namespace}`;
}

function database(): Promise<IDBPDatabase<PersonalStateDB>> {
  if (databasePromise) return databasePromise;
  // iOS can close the connection of a suspended app, and an open can fail once.
  // Forget a lost connection so the next sync opens a new one.
  const forget = () => { if (databasePromise === opened) databasePromise = null; };
  const opened = openDB<PersonalStateDB>("lifeos-personal-state", 2, {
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
    terminated: forget,
  });
  databasePromise = opened;
  opened.catch(forget);
  return opened;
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
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  source: "cloud" | "device" = "cloud",
): Promise<void> {
  const db = await database();
  const detectedAt = new Date().toISOString();
  await db.put("workspaceConflicts", {
    id: `${workspaceId}:${current.namespace}:${current.revision}:${source}`,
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

/** Never acknowledge an older upload over a newer unsent local revision. */
async function saveAcknowledged(
  workspaceId: string,
  uploaded: WorkspaceCachedPersonalState,
  envelope: PersonalStateEnvelope,
): Promise<void> {
  const db = await database();
  const transaction = db.transaction("workspaceStates", "readwrite");
  const id = stateId(workspaceId, envelope.namespace);
  const latest = await transaction.store.get(id);
  unconfirmedUploads.delete(id);
  const changedDuringUpload = Boolean(latest?.dirty && latest.fingerprint !== uploaded.fingerprint);
  if (changedDuringUpload && latest) {
    await transaction.store.put({
      ...latest, revision: envelope.revision,
      ...(envelope.namespace === "gym" ? {} : { base: { payload: envelope.payload } }),
    });
  } else {
    await transaction.store.put({
      id, workspaceId, namespace: envelope.namespace,
      payload: envelope.payload, fingerprint: fingerprint(envelope.payload),
      revision: envelope.revision, dirty: false,
    });
  }
  await transaction.done;
  if (changedDuringUpload) scheduleFlush(workspaceId, envelope.namespace);
}

/** The server now holds a merge this device has not applied. Keep the uploaded copy and its old
 * revision as synced, so the next read sees the merge as newer and applies it here. */
async function saveMerged(workspaceId: string, uploaded: WorkspaceCachedPersonalState): Promise<void> {
  const db = await database();
  const transaction = db.transaction("workspaceStates", "readwrite");
  const latest = await transaction.store.get(uploaded.id);
  unconfirmedUploads.delete(uploaded.id);
  const changedDuringUpload = Boolean(latest?.dirty && latest.fingerprint !== uploaded.fingerprint);
  await transaction.store.put(changedDuringUpload && latest
    ? { ...latest, base: { payload: uploaded.payload } }
    : { ...uploaded, dirty: false, base: undefined });
  await transaction.done;
  if (changedDuringUpload) scheduleFlush(workspaceId, uploaded.namespace);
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
  // Hydration, online recovery and debounce timers can all flush the same state.
  // Sharing one upload prevents competing PUTs and stale conflict retries.
  const key = stateId(workspaceId, namespace);
  const existing = inFlightFlushes.get(key);
  if (existing) return existing;
  const flush = flushPersonalStateForWorkspaceOnce(workspaceId, namespace);
  inFlightFlushes.set(key, flush);
  try {
    return await flush;
  } finally {
    if (inFlightFlushes.get(key) === flush) inFlightFlushes.delete(key);
  }
}

async function flushPersonalStateForWorkspaceOnce(
  workspaceId: string,
  namespace: PersonalStateNamespace,
): Promise<"cloud" | "offline"> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  const record = await readState(workspaceId, namespace);
  if (!record?.dirty) return "cloud";
  const sent = [...(unconfirmedUploads.get(record.id) ?? []), record.fingerprint].slice(-8);
  unconfirmedUploads.set(record.id, sent);

  try {
    const saved = await putRemote(workspaceId, namespace, record.payload, record.revision);
    await saveAcknowledged(workspaceId, record, saved);
    return "cloud";
  } catch (error) {
    const conflict = error as Error & { current?: PersonalStateEnvelope | null };
    if (!conflict.current) return "offline";

    // Our own earlier upload is not another device's change.
    const currentFingerprint = fingerprint(conflict.current.payload);
    if (sent.includes(currentFingerprint)) {
      try {
        const saved = currentFingerprint === record.fingerprint
          ? conflict.current
          : await putRemote(workspaceId, namespace, record.payload, conflict.current.revision);
        await saveAcknowledged(workspaceId, record, saved);
        return "cloud";
      } catch {
        return "offline";
      }
    }

    // Gym edits can include deletions and changes to the SAME set. A blind
    // last-writer-wins retry would destroy another device's newer workout.
    // Keep our dirty copy and the remote snapshot recoverable instead.
    if (namespace === "gym") {
      try { await archiveConflict(workspaceId, conflict.current); } catch { /* Retain the queued local edit regardless. */ }
      if (typeof window !== "undefined") window.dispatchEvent(new Event("lifeos:gym-sync-conflict"));
      return "offline";
    }
    try {
      await archiveConflict(workspaceId, conflict.current);
      const sentMerge = sentMerges.get(record.id);
      const base = sentMerge?.fingerprint === currentFingerprint ? sentMerge.payload : record.base?.payload;
      const combined = namespace === "preferences"
        ? mergeState(withLook(base), withLook(record.payload), withLook(conflict.current.payload, withLook(record.payload) as Partial<LifeOSPreferences>))
        : mergeState(base, record.payload, conflict.current.payload);
      const merged = namespace === "trackers" ? withLatestCompletions(combined) : combined;
      const mergedFingerprint = fingerprint(merged);
      if (mergedFingerprint !== currentFingerprint) {
        sentMerges.set(record.id, { fingerprint: mergedFingerprint, payload: record.payload });
        await putRemote(workspaceId, namespace, merged, conflict.current.revision);
      }
      sentMerges.delete(record.id);
      await saveMerged(workspaceId, record);
      return "cloud";
    } catch {
      return "offline";
    }
  }
}

/** The Gym state saved in this browser, which can be newer than the last queued copy. */
async function queueSavedGymEdits(workspaceId: string, queued: string): Promise<void> {
  if (typeof window === "undefined") return;
  let saved: GymState;
  try {
    if (!isGymState(JSON.parse(profileLocalStorage().getItem("lifeos.gym.v1") ?? "null"))) return;
    saved = loadGymState();
  } catch {
    return;
  }
  if (fingerprint(saved) !== queued) await queuePersonalStateSyncForWorkspace(workspaceId, "gym", saved);
}

/**
 * Explicit Gym-only recovery. The server copy remains the base: add missing
 * sessions, and preserve different same-ID local sessions under recovery IDs.
 * Never assume a second profile's workspace is an acceptable recovery source.
 * This only operates on the currently selected workspace.
 */
export async function resolveGymSyncConflict(): Promise<{ state: GymState; applied: boolean }> {
  const workspaceId = getWorkspaceId();
  let pending = await readState(workspaceId, "gym");
  if (pending?.dirty) {
    await queueSavedGymEdits(workspaceId, pending.fingerprint);
    pending = await readState(workspaceId, "gym");
  }
  if (!pending?.dirty || !isGymState(pending.payload)) throw new Error("No recoverable Gym edits found on this device.");
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await getRemote(workspaceId, "gym");
    if (!remote || !isGymState(remote.payload)) throw new Error("Cloud Gym history is unavailable. Nothing was changed.");
    const merged = mergeGymStates(remote.payload, pending.payload as GymState);
    // Preserve both source snapshots BEFORE attempting a replacement.
    await archiveConflict(workspaceId, remote);
    await archiveConflict(workspaceId, {
      namespace: "gym", payload: pending.payload, revision: pending.revision,
      updatedAt: new Date().toISOString(),
    }, "device");
    try {
      const saved = await putRemote(workspaceId, "gym", merged, remote.revision);
      // Sets logged during the merge are not part of it. Leave them on their old
      // revision, so uploading them asks to merge again instead of replacing it.
      await queueSavedGymEdits(workspaceId, pending.fingerprint);
      const latest = await readState(workspaceId, "gym");
      if (latest?.dirty && latest.fingerprint !== pending.fingerprint) {
        return { state: latest.payload as GymState, applied: false };
      }
      await saveClean(workspaceId, saved);
      return { state: merged, applied: true };
    } catch (error) {
      const conflict = error as Error & { current?: PersonalStateEnvelope | null };
      if (!conflict.current || attempt === 2) throw new Error("Another device is still editing Gym. Retry when it finishes.");
    }
  }
  throw new Error("Gym recovery could not complete.");
}

/** Distinguish an actual cloud conflict from ordinary offline, queued edits. */
export async function gymPendingSync(): Promise<boolean> {
  const workspaceId = getWorkspaceId();
  const cached = await readState(workspaceId, "gym");
  if (!cached?.dirty) return false;
  const db = await database();
  const archived = await db.getAllFromIndex("workspaceConflicts", "by-workspace", workspaceId);
  // Archives are kept after a merge. Only a cloud copy newer than our base is unresolved.
  return archived.some((entry) => entry.namespace === "gym" && entry.revision > cached.revision);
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
  before?: unknown,
): Promise<void> {
  const db = await database();
  const id = stateId(workspaceId, namespace);
  const transaction = db.transaction("workspaceStates", "readwrite");
  const current = await transaction.store.get(id);
  const nextFingerprint = fingerprint(payload);
  if (current && current.fingerprint === nextFingerprint && !current.dirty) {
    await transaction.done;
    return;
  }
  await transaction.store.put({
    id,
    workspaceId,
    namespace,
    payload,
    fingerprint: nextFingerprint,
    revision: current?.revision ?? 0,
    dirty: true,
    // Gym never merges by itself, and its history is too large to keep twice.
    ...(namespace === "gym" ? {} : { base: current?.dirty ? current.base : { payload: current ? current.payload : before } }),
  });
  await transaction.done;
  scheduleFlush(workspaceId, namespace);
}

/** `before` is the copy the edit was made to. It is only needed until this device has synced once:
 * without it, a new device's defaults would count as choices and replace the real ones. */
export async function queuePersonalStateSync(
  namespace: PersonalStateNamespace,
  payload: unknown,
  before?: unknown,
): Promise<void> {
  if (typeof window === "undefined") return;
  await queuePersonalStateSyncForWorkspace(getWorkspaceId(), namespace, payload, before);
}

export interface PersonalStateHydration<T> {
  payload: T;
  source: "local" | "cloud" | "cache";
  changed: boolean;
  /** Call once a changed cloud payload has been applied on this device. */
  accept?: () => Promise<void>;
}

/**
 * The synced revision is the base of the next upload, so record a newer one only
 * after its payload is applied. Otherwise an edit of the old copy, or a failed
 * apply, would replace another device's work without a revision conflict.
 */
async function settleRemote<T>(
  workspaceId: string,
  remote: PersonalStateEnvelope,
  localFingerprint: string,
): Promise<PersonalStateHydration<T>> {
  const payload = remote.payload as T;
  if (fingerprint(payload) === localFingerprint) {
    await saveClean(workspaceId, remote);
    return { payload, source: "cloud", changed: false };
  }
  return { payload, source: "cloud", changed: true, accept: () => saveClean(workspaceId, remote) };
}

export async function hydratePersonalState<T>(
  namespace: PersonalStateNamespace,
  localPayload: T,
  hasPersistedLocalValue: boolean,
  onRemoteChecked?: () => void,
): Promise<PersonalStateHydration<T>> {
  const workspaceId = getWorkspaceId();
  let cached = await readState(workspaceId, namespace);
  const localFingerprint = fingerprint(localPayload);

  // Preserve a compatible v1 cache for the workspace that still has the same
  // local payload. A mismatched legacy record has ambiguous ownership and must
  // never be attached to the current workspace.
  const linked = typeof window !== "undefined" && mountedDeviceLink();
  if (!cached && !linked) {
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

  // A failed flush leaves unsent edits in IndexedDB. Never let a later
  // successful remote read replace them, regardless of namespace.
  if (cached?.dirty) {
    const pending = hasPersistedLocalValue ? localPayload : cached.payload as T;
    return { payload: pending, source: "local", changed: fingerprint(pending) !== localFingerprint };
  }

  try {
    const remote = await getRemote(workspaceId, namespace);
    if (!remote) {
      if ((linked || namespace === "gym") && !hasPersistedLocalValue) {
        onRemoteChecked?.();
        if (cached) return { payload: cached.payload as T, source: "cache", changed: cached.fingerprint !== localFingerprint };
        return { payload: localPayload, source: "local", changed: false };
      }
      if (hasPersistedLocalValue || localPayload !== undefined) {
        await queuePersonalStateSyncForWorkspace(workspaceId, namespace, localPayload);
        if (await flushPersonalStateForWorkspace(workspaceId, namespace) === "cloud") onRemoteChecked?.();
      } else onRemoteChecked?.();
      return { payload: localPayload, source: "local", changed: false };
    }

    // With nothing saved in the browser, the local payload is a manufactured default. It must
    // never overwrite real history, so the Durable Object wins.
    if (!hasPersistedLocalValue || !cached) {
      return await settleRemote<T>(workspaceId, remote, localFingerprint);
    }

    if (cached.fingerprint !== localFingerprint && fingerprint(remote.payload) !== localFingerprint) {
      await queuePersonalStateSyncForWorkspace(workspaceId, namespace, localPayload);
      const source = await flushPersonalStateForWorkspace(workspaceId, namespace);
      return { payload: localPayload, source: source === "cloud" ? "cloud" : "local", changed: false };
    }

    if (remote.revision > cached.revision || fingerprint(remote.payload) !== cached.fingerprint) {
      return await settleRemote<T>(workspaceId, remote, localFingerprint);
    }

    return { payload: localPayload, source: "cloud", changed: false };
  } catch {
    if (cached && !cached.dirty) {
      // A local value that differs from the last synced copy is an edit made
      // just before the app closed. Queue it; the cache only fills a missing one.
      if (hasPersistedLocalValue && cached.fingerprint !== localFingerprint) {
        await queuePersonalStateSyncForWorkspace(workspaceId, namespace, localPayload);
        return { payload: localPayload, source: "local", changed: false };
      }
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
