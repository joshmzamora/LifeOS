/**
 * Task operation queue and local snapshot/import markers; do not drop data during sync.
 * See root AGENTS.md and docs/RUNTIME_DATA_FLOW.md for cross-file invariants.
 */
import {
  parseTodoOperation,
  type TodoOperation,
  type TodoSnapshot,
} from "@/lib/storage/shared-todos";
import { listStorageKeys, removeEverywhere } from "@/lib/storage/profile-storage";

// These physical key names are intentionally stable for backward compatibility.
// Profile isolation is provided by profileLocalStorage(), not by changing these keys.
const TODO_CACHE_STORAGE_KEY = "lifeos.shared-josh-todos.cache.v1";
export const TODO_QUEUE_STORAGE_PREFIX = "lifeos.shared-josh-todos.op.v1:";
const TODO_IMPORTED_MARKER_PREFIX = "lifeos.shared-josh-todos.imported:";

export function readPendingTodoOperations(storage: Storage): TodoOperation[] {
  const operations: TodoOperation[] = [];

  for (const key of listStorageKeys(storage)) {
    if (!key.startsWith(TODO_QUEUE_STORAGE_PREFIX)) continue;

    try {
      const operation = parseTodoOperation(JSON.parse(storage.getItem(key) ?? "null"));
      // Sync removes by operation.id. A different storage-key suffix would leave
      // the record stuck in the queue and replay it indefinitely. Keep the
      // mismatched entry on disk for manual recovery rather than deleting it.
      if (operation && key === TODO_QUEUE_STORAGE_PREFIX + operation.id) operations.push(operation);
    } catch {
      // Preserve malformed entries for manual recovery instead of deleting them.
    }
  }

  return operations.sort((left, right) =>
    (left.queuedAt ?? 0) - (right.queuedAt ?? 0) || left.id.localeCompare(right.id));
}

export function queueTodoOperation(storage: Storage, operation: TodoOperation): void {
  storage.setItem(TODO_QUEUE_STORAGE_PREFIX + operation.id, JSON.stringify(operation));
}

export function removeQueuedTodoOperation(storage: Storage, operationId: string): void {
  storage.removeItem(TODO_QUEUE_STORAGE_PREFIX + operationId);
}

export function readTodoSnapshotCache(storage: Storage): TodoSnapshot | null {
  const raw = storage.getItem(TODO_CACHE_STORAGE_KEY);
  if (!raw) return null;

  try {
    const snapshot = JSON.parse(raw) as TodoSnapshot;
    return Array.isArray(snapshot.tasks) && Number.isSafeInteger(snapshot.revision)
      ? snapshot
      : null;
  } catch {
    return null;
  }
}

export function writeTodoSnapshotCache(storage: Storage, snapshot: TodoSnapshot): void {
  storage.setItem(TODO_CACHE_STORAGE_KEY, JSON.stringify(snapshot));
}

/** Signing out takes every saved copy of the list off this device. Changes that aren't sent yet stay in their queues. */
export function forgetTodoSnapshots(): void {
  removeEverywhere(TODO_CACHE_STORAGE_KEY);
}

function todoImportMarkerKey(taskId: string): string {
  return TODO_IMPORTED_MARKER_PREFIX + taskId;
}

export function hasTodoImportMarker(storage: Storage, taskId: string): boolean {
  return storage.getItem(todoImportMarkerKey(taskId)) !== null;
}

export function markTodoImported(storage: Storage, taskId: string): void {
  storage.setItem(todoImportMarkerKey(taskId), "1");
}
