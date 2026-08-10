import { normalizeLifeOSSnapshot, type LifeOSSnapshot } from "@lifeos/core";
import { openDB, type DBSchema } from "idb";

interface LifeOSCacheDatabase extends DBSchema {
  snapshots: {
    key: string;
    value: {
      workspaceId: string;
      snapshot: LifeOSSnapshot;
      cachedAt: string;
    };
  };
}

const cacheDatabase = () =>
  openDB<LifeOSCacheDatabase>("lifeos-offline-cache", 1, {
    upgrade(database) {
      if (!database.objectStoreNames.contains("snapshots")) {
        database.createObjectStore("snapshots", { keyPath: "workspaceId" });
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
