import { normalizeLifeOSSnapshot, type LifeOSSnapshot } from "@lifeos/core";
import { openDB, type DBSchema } from "idb";
import type { OfflineMutationRecord } from "@/lib/offline/offline-mutation-queue";

interface LifeOSCacheDatabase extends DBSchema {
  snapshots: {
    key: string;
    value: {
      workspaceId: string;
      snapshot: LifeOSSnapshot;
      cachedAt: string;
    };
  };
  offlineMutations: {
    key: string;
    value: OfflineMutationRecord;
    indexes: { "by-workspace": string };
  };
}

const cacheDatabase = () =>
  openDB<LifeOSCacheDatabase>("lifeos-offline-cache", 2, {
    upgrade(database) {
      if (!database.objectStoreNames.contains("snapshots")) {
        database.createObjectStore("snapshots", { keyPath: "workspaceId" });
      }
      if (!database.objectStoreNames.contains("offlineMutations")) {
        const queue = database.createObjectStore("offlineMutations", { keyPath: "id" });
        queue.createIndex("by-workspace", "workspaceId");
      }
    },
  });

export async function readCachedSnapshot(workspaceId: string): Promise<LifeOSSnapshot | null> {
  const database = await cacheDatabase();
  const cached = await database.get("snapshots", workspaceId);
  return cached?.snapshot ? normalizeLifeOSSnapshot(cached.snapshot) : null;
}

export async function writeCachedSnapshot(
  workspaceId: string,
  snapshot: LifeOSSnapshot,
): Promise<void> {
  const database = await cacheDatabase();
  await database.put("snapshots", {
    workspaceId,
    snapshot,
    cachedAt: new Date().toISOString(),
  });
}

export async function readOfflineMutations(workspaceId: string): Promise<OfflineMutationRecord[]> {
  const database = await cacheDatabase();
  const values = await database.getAllFromIndex("offlineMutations", "by-workspace", workspaceId);
  return values.sort((a, b) => a.enqueuedAt.localeCompare(b.enqueuedAt) || a.id.localeCompare(b.id));
}

export async function writeOfflineMutation(record: OfflineMutationRecord): Promise<void> {
  const database = await cacheDatabase();
  await database.put("offlineMutations", record);
}

export async function removeOfflineMutation(id: string): Promise<void> {
  const database = await cacheDatabase();
  await database.delete("offlineMutations", id);
}

export async function removeFailedOfflineMutations(workspaceId: string): Promise<void> {
  const database = await cacheDatabase();
  const transaction = database.transaction("offlineMutations", "readwrite");
  const index = transaction.store.index("by-workspace");
  let cursor = await index.openCursor(workspaceId);
  while (cursor) {
    if (cursor.value.status === "failed") await cursor.delete();
    cursor = await cursor.continue();
  }
  await transaction.done;
}

export async function pruneSyncedOfflineMutations(
  workspaceId: string,
  syncedBefore: string,
): Promise<void> {
  const database = await cacheDatabase();
  const transaction = database.transaction("offlineMutations", "readwrite");
  const index = transaction.store.index("by-workspace");
  let cursor = await index.openCursor(workspaceId);
  while (cursor) {
    const value = cursor.value;
    if (value.status === "synced" && value.syncedAt && value.syncedAt < syncedBefore) {
      await cursor.delete();
    }
    cursor = await cursor.continue();
  }
  await transaction.done;
}
