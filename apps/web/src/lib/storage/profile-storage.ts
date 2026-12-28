/**
 * Profile-scoped browser storage and compatibility keys; avoid cross-profile leaks and render-time browser APIs.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import { PERSONAL_PROFILE_STORAGE_KEY, resolvePersonalProfile } from "../personalization/personal-profile";
import { adoptProfileBridge, readProfileWorkspaceBridge } from "./profile-workspace-bridge";
import { WORKSPACE_ID_PATTERN } from "./workspace-identity";

export const PROFILE_STORAGE_PREFIX = "lifeos.profile-state.";
const PREFIX = PROFILE_STORAGE_PREFIX;
export const deviceLinkKey = (id: string) => `lifeos.profile-workspace.${id}.linked.v1`;
function scopePrefix(id: string, linked: string | null) {
  return linked ? `${PREFIX}${id}.linked.${linked}:` : `${PREFIX}${id}.v1:`;
}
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
export function createProfileStorage(storage: Storage, profileId: string, linked: string | null = null): Storage {
  const prefix = scopePrefix(profileId, linked);
  const adoptLegacy = profileId === "josh" && !linked;
  const physicalKey = (key: string) => identityKey(key) ? key : prefix + key;
  const keys = () => {
    const result = new Set<string>();
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key || identityKey(key)) continue;
      if (key.startsWith(prefix)) result.add(key.slice(prefix.length));
      else if (adoptLegacy && legacyLifeOSKey(key)) result.add(key);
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
      if (value !== null || !adoptLegacy || !legacyLifeOSKey(key)) return value;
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
      if (adoptLegacy && legacyLifeOSKey(key)) storage.removeItem(key);
    },
    clear() { for (const key of keys()) this.removeItem(key); },
  };
  scopedKeyReaders.set(adapter, keys);
  return adapter;
}

/** Removes one saved value from every place this profile keeps its own on this device: its own workspace
 * and each one it was linked to. For something that must not stay behind, such as a list after signing out. */
export function removeEverywhere(key: string, storage: Storage = window.localStorage, profileId: string = context().id): void {
  const mine = `${PREFIX}${profileId}.`;
  for (const physical of listStorageKeys(storage)) {
    if (physical.startsWith(mine) && physical.endsWith(`:${key}`)) storage.removeItem(physical);
  }
  if (profileId === "josh" && legacyLifeOSKey(key)) storage.removeItem(key);
}

/** Read the current choice for device preferences, independent of the mounted workspace. */
export function storedProfileId(raw: Storage): string {
  return resolvePersonalProfile(raw)?.id ?? "none";
}

const localContexts = new WeakMap<Storage, { id: string; linked: string | null; local: Storage; session?: Storage }>();
function context() {
  const raw = window.localStorage;
  let current = localContexts.get(raw);
  if (!current) {
    // app/layout.tsx has normally done this already, before the first paint.
    try { adoptProfileBridge(raw, readProfileWorkspaceBridge(document.cookie)); } catch { /* Browser persistence is optional. */ }
    const id = storedProfileId(raw);
    const saved = raw.getItem(deviceLinkKey(id));
    const linked = saved && WORKSPACE_ID_PATTERN.test(saved) ? saved : null;
    current = { id, linked, local: createProfileStorage(raw, id, linked) };
    localContexts.set(raw, current);
  }
  return current;
}

/** Fixed until reload so late writes in an existing tab retain their original destination. */
export function mountedDeviceLink(): string | null {
  try { return context().linked; } catch { return null; }
}
export function profileLocalStorage(): Storage { return context().local; }
export function profileSessionStorage(): Storage {
  const current = context();
  return current.session ??= createProfileStorage(window.sessionStorage, current.id, current.linked);
}

/** Translate only this profile's storage events; ignore another profile's writes. */
export function profileStorageEventKey(key: string | null): string | null {
  if (key === null || identityKey(key)) return key;
  const { id, linked } = context();
  const prefix = scopePrefix(id, linked);
  if (key.startsWith(prefix)) return key.slice(prefix.length);
  return !linked && id === "josh" && legacyLifeOSKey(key) ? key : null;
}
