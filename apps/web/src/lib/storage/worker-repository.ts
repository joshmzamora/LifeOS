import { normalizeLifeOSSnapshot, type LifeOSSnapshot } from "@lifeos/core";
import { readCachedSnapshot, writeCachedSnapshot } from "./indexed-db-snapshot-cache";
import { getWorkspaceId, WORKSPACE_HEADER } from "./workspace";

export class WorkerLifeOSRepository {
  private workspaceId = getWorkspaceId();

  async getSnapshot(): Promise<LifeOSSnapshot> {
    try {
      const response = await fetch("/api/data", {
        cache: "no-store",
        signal: AbortSignal.timeout(4_000),
        headers: { [WORKSPACE_HEADER]: this.workspaceId },
      });
      if (!response.ok) throw new Error(`LifeOS data request failed with ${response.status}`);
      const snapshot = normalizeLifeOSSnapshot((await response.json()) as LifeOSSnapshot);
      await writeCachedSnapshot(this.workspaceId, snapshot);
      return snapshot;
    } catch (error) {
      const cached = await readCachedSnapshot(this.workspaceId);
      if (cached) return normalizeLifeOSSnapshot(cached);
      throw error;
    }
  }
}
