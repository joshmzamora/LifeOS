import { normalizeLifeOSSnapshot, type LifeOSSnapshot } from "@lifeos/core";
import { readCachedSnapshot, writeCachedSnapshot } from "./indexed-db-snapshot-cache";
import { getWorkspaceId, WORKSPACE_HEADER } from "./workspace";

export type LifeOSReadSource = "worker" | "cache";

interface RepositoryOptions {
  fetcher?: typeof fetch;
  workspaceId?: string;
  readCache?: typeof readCachedSnapshot;
  writeCache?: typeof writeCachedSnapshot;
}

export class WorkerLifeOSRepository {
  private readonly workspaceId: string;
  private readonly fetcher: typeof fetch;
  private readonly readCache: typeof readCachedSnapshot;
  private readonly writeCache: typeof writeCachedSnapshot;
  lastReadSource: LifeOSReadSource | null = null;

  constructor(options: RepositoryOptions = {}) {
    this.workspaceId = options.workspaceId ?? getWorkspaceId();
    // Native browser fetch must retain the global receiver. Mock fetchers do not
    // expose this, which made the production PWA fail before issuing a request.
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
    this.readCache = options.readCache ?? readCachedSnapshot;
    this.writeCache = options.writeCache ?? writeCachedSnapshot;
  }

  async getSnapshot(): Promise<LifeOSSnapshot> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4_000);
    try {
      const response = await this.fetcher("/api/data", {
        cache: "no-store",
        signal: controller.signal,
        headers: { [WORKSPACE_HEADER]: this.workspaceId },
      });
      if (!response.ok) throw new Error(`LifeOS data request failed with ${response.status}`);
      const snapshot = normalizeLifeOSSnapshot((await response.json()) as LifeOSSnapshot);
      this.lastReadSource = "worker";
      try {
        await this.writeCache(this.workspaceId, snapshot);
      } catch {
        // A browser can deny IndexedDB while the authoritative Worker remains healthy.
      }
      return snapshot;
    } catch (error) {
      let cached: LifeOSSnapshot | null = null;
      try {
        cached = await this.readCache(this.workspaceId);
      } catch {
        // Preserve the Worker failure when browser storage is unavailable too.
      }
      if (cached) {
        this.lastReadSource = "cache";
        return normalizeLifeOSSnapshot(cached);
      }
      this.lastReadSource = null;
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}
