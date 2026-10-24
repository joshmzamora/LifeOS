import { describe, expect, it } from "vitest";
import type { Task } from "@lifeos/core";
import type { TodoOperation } from "@/lib/storage/shared-todos";
import {
  TODO_QUEUE_STORAGE_PREFIX,
  hasTodoImportMarker,
  markTodoImported,
  queueTodoOperation,
  readPendingTodoOperations,
  readTodoSnapshotCache,
  removeQueuedTodoOperation,
  writeTodoSnapshotCache,
} from "./todo-local-store";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

function operation(id: string, queuedAt: number): TodoOperation {
  return {
    id,
    taskId: `task-${id}`,
    kind: "create",
    patch: { title: id },
    queuedAt,
  };
}

function task(id: string): Task {
  return {
    id,
    title: id,
    completed: false,
    priority: "normal",
    schedulingType: "flexible",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
}

describe("todo local store", () => {
  it("reads only valid queued operations in deterministic order", () => {
    const storage = new MemoryStorage();
    queueTodoOperation(storage, operation("later", 20));
    queueTodoOperation(storage, operation("first", 10));
    storage.setItem(TODO_QUEUE_STORAGE_PREFIX + "broken", "{not json");
    storage.setItem("unrelated", "value");

    expect(readPendingTodoOperations(storage).map(item => item.id)).toEqual(["first", "later"]);
  });

  it("skips mismatched queue keys without deleting recoverable data", () => {
    const storage = new MemoryStorage();
    const mismatched = operation("actual-id", 1);
    const wrongKey = TODO_QUEUE_STORAGE_PREFIX + "wrong-id";
    storage.setItem(wrongKey, JSON.stringify(mismatched));
    queueTodoOperation(storage, operation("valid-id", 2));

    // The sync loop removes records by operation ID. Processing the wrong-key
    // record would leave it behind and cause repeated uploads on every pass.
    expect(readPendingTodoOperations(storage).map(item => item.id)).toEqual(["valid-id"]);
    expect(storage.getItem(wrongKey)).toBe(JSON.stringify(mismatched));
  });

  it("removes a queued operation without touching the others", () => {
    const storage = new MemoryStorage();
    queueTodoOperation(storage, operation("a", 1));
    queueTodoOperation(storage, operation("b", 2));

    removeQueuedTodoOperation(storage, "a");

    expect(readPendingTodoOperations(storage).map(item => item.id)).toEqual(["b"]);
  });

  it("round-trips a validated snapshot cache and ignores invalid cache data", () => {
    const storage = new MemoryStorage();
    const snapshot = { revision: 3, tasks: [task("a")] };

    writeTodoSnapshotCache(storage, snapshot);
    expect(readTodoSnapshotCache(storage)).toEqual(snapshot);

    storage.setItem("lifeos.shared-josh-todos.cache.v1", JSON.stringify({ revision: "bad", tasks: [] }));
    expect(readTodoSnapshotCache(storage)).toBeNull();
  });

  it("tracks legacy import markers separately from queued operations", () => {
    const storage = new MemoryStorage();
    expect(hasTodoImportMarker(storage, "task-a")).toBe(false);

    markTodoImported(storage, "task-a");

    expect(hasTodoImportMarker(storage, "task-a")).toBe(true);
    expect(readPendingTodoOperations(storage)).toEqual([]);
  });
});
