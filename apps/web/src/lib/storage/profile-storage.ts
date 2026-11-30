/**
 * Profile-scoped browser storage and compatibility keys; avoid cross-profile leaks and render-time browser APIs.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import { PERSONAL_PROFILE_STORAGE_KEY, resolvePersonalProfile } from "../personalization/personal-profile";
import { readProfileWorkspaceBridge } from "./profile-workspace-bridge";

export const PROFILE_STORAGE_PREFIX = "lifeos.profile-state.";
const PREFIX = PROFILE_STORAGE_PREFIX;
const scopedKeyReaders = new WeakMap<Storage, () => string[]>();

/** Enumerate a storage adapter once, without rebuilding its filtered key list for every index. */
export function listStorageKeys(storage: Storage): string[] {
  const scoped = scopedKeyReaders.get(storage);
  if (scoped) return scoped();
  const result: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null) result.push(key);
  }
  return result;
}
function identityKey(key: string): boolean {
  return key === PERSONAL_PROFILE_STORAGE_KEY || key === "lifeos.workspace" || key.startsWith("lifeos.profile-workspace.");
}
function legacyLifeOSKey(key: string): boolean {
  // Only LifeOS-owned unscoped keys belong to Josh; never adopt another app's storage.
  return key.startsWith("lifeos.") && !key.startsWith(PREFIX) && !identityKey(key);
}

/** An explicit storage adapter; never patches the browser's Storage API.
 * Legacy unscoped state belongs to Josh. Other profiles start independently.
 */
export function createProfileStorage(storage: Storage, profileId: string): Storage {
  const prefix = `${PREFIX}${profileId}.v1:`;
  const physicalKey = (key: string) => identityKey(key) ? key : prefix + key;
  const keys = () => {
    const result = new Set<string>();
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key || identityKey(key)) continue;
      if (key.startsWith(prefix)) result.add(key.slice(prefix.length));
      else if (profileId === "josh" && legacyLifeOSKey(key)) result.add(key);
    }
    return [...result];
  };
  const adapter: Storage = {
    get length() { return keys().length; },
    key(index) { return keys()[index] ?? null; },
    getItem(key) {
      // Keep an already mounted page on its original profile until reload.
      if (key === PERSONAL_PROFILE_STORAGE_KEY) return profileId;
      const value = storage.getItem(physicalKey(key));
      if (value !== null || profileId !== "josh" || !legacyLifeOSKey(key)) return value;
      const legacy = storage.getItem(key);
      if (legacy !== null) {
        try {
          storage.setItem(physicalKey(key), legacy);
          storage.removeItem(key);
        } catch { /* Keep reading recoverable legacy state if storage is full or read-only. */ }
      }
      return legacy;
    },
    setItem(key, value) { storage.setItem(physicalKey(key), value); },
    removeItem(key) {
      storage.removeItem(physicalKey(key));
      if (profileId === "josh" && legacyLifeOSKey(key)) storage.removeItem(key);
    },
    clear() { for (const key of keys()) this.removeItem(key); },
  };
  scopedKeyReaders.set(adapter, keys);
  return adapter;
}

const localContexts = new WeakMap<Storage, { id: string; local: Storage; session?: Storage }>();
function context() {
  const raw = window.localStorage;
  let current = localContexts.get(raw);
  if (!current) {
    // iOS can copy cookies into a new Home Screen app without its local storage.
    // Carry the person along with the recovery workspace, never just its UUID.
    try {
      if (raw.getItem(PERSONAL_PROFILE_STORAGE_KEY) === null && raw.getItem("lifeos.workspace") === null) {
        const bridge = readProfileWorkspaceBridge(document.cookie);
        if (bridge) {
          raw.setItem(PERSONAL_PROFILE_STORAGE_KEY, bridge.profileId);
          raw.setItem(`lifeos.profile-workspace.${bridge.profileId}.v1`, bridge.workspaceId);
        }
      }
    } catch { /* Browser persistence is optional. */ }
    const id = resolvePersonalProfile(raw)?.id ?? "none";
    current = { id, local: createProfileStorage(raw, id) };
    localContexts.set(raw, current);
  }
  return current;
}

export function profileLocalStorage(): Storage { return context().local; }
export function profileSessionStorage(): Storage {
  const current = context();
  return current.session ??= createProfileStorage(window.sessionStorage, current.id);
}

/** Translate only this profile's storage events; ignore another profile's writes. */
export function profileStorageEventKey(key: string | null): string | null {
  if (key === null || identityKey(key)) return key;
  const prefix = `${PREFIX}${context().id}.v1:`;
  if (key.startsWith(prefix)) return key.slice(prefix.length);
  return context().id === "josh" && legacyLifeOSKey(key) ? key : null;
}
