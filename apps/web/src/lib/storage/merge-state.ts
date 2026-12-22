/** Three-way merge of a synced JSON state that two devices changed. `base` is the last copy both
 * had, so an edit, an addition and a deletion can be told apart. When both changed the very same
 * value, this device's wins. */
import { samePersistedValue } from "./shared-todos";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isPrimitive = (value: unknown) => value === null || typeof value !== "object";

/** Items by ID, or null unless every item has its own. */
function byId(value: unknown): Map<string, unknown> | null {
  if (!Array.isArray(value)) return null;
  const items = new Map<string, unknown>();
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string" || items.has(item.id)) return null;
    items.set(item.id, item);
  }
  return items;
}

export function mergeState(base: unknown, local: unknown, remote: unknown): unknown {
  if (samePersistedValue(local, base) || samePersistedValue(local, remote)) return remote;
  if (samePersistedValue(remote, base)) return local;
  // One side deleted what the other edited: keep the edit.
  if (local === undefined) return remote;
  if (remote === undefined) return local;

  if (isRecord(local) && isRecord(remote)) {
    const before = isRecord(base) ? base : {};
    const merged = [...new Set([...Object.keys(local), ...Object.keys(remote)])]
      .map((key) => [key, mergeState(before[key], local[key], remote[key])] as const)
      .filter(([, value]) => value !== undefined);
    return Object.fromEntries(merged);
  }

  const localItems = byId(local);
  const remoteItems = byId(remote);
  if (localItems && remoteItems) {
    const before = byId(base) ?? new Map<string, unknown>();
    return [...new Set([...localItems.keys(), ...remoteItems.keys()])]
      .map((id) => mergeState(before.get(id), localItems.get(id), remoteItems.get(id)))
      .filter((item) => item !== undefined);
  }

  if (Array.isArray(local) && Array.isArray(remote) && [...local, ...remote].every(isPrimitive)) {
    const before = Array.isArray(base) ? base : [];
    const merged = [
      ...local.filter((item) => remote.includes(item) || !before.includes(item)),
      ...remote.filter((item) => !local.includes(item) && !before.includes(item)),
    ];
    // If each side kept something different, an empty list is nobody's choice.
    return merged.length || !remote.length ? merged : local;
  }
  return local;
}
