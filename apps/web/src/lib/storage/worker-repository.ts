import type {
  EntityType,
  Event,
  LifeOSRepository,
  LifeOSSnapshot,
  Routine,
  Task,
} from "@lifeos/core";
import { EMPTY_SNAPSHOT, normalizeLifeOSSnapshot } from "@lifeos/core";
import { readCachedSnapshot, writeCachedSnapshot } from "@/lib/storage/indexed-db-snapshot-cache";

const LEGACY_WORKSPACE_KEY = "lifeos.workspace";
const LEGACY_WORKSPACE_PATTERN = /^[a-zA-Z0-9_-]{20,64}$/;

type CachedSchedulableType = "event" | "task" | "routine";

export class WorkerLifeOSRepository implements LifeOSRepository {
  private readonly cacheKey: string;
  private migrationPromise: Promise<void> | null = null;

  constructor(userId: string) {
    this.cacheKey = `better-auth:${userId}`;
  }

  private async request(init?: RequestInit): Promise<Response> {
    const response = await fetch("/api/data", {
      ...init,
      cache: "no-store",
      signal: init?.signal ?? AbortSignal.timeout(4000),
      headers: {
        "content-type": "application/json",
        ...init?.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`LifeOS data request failed with ${response.status}`);
    }
    return response;
  }

  private ensureLegacyMigrated(): Promise<void> {
    if (!this.migrationPromise) {
      this.migrationPromise = this.migrateLegacyWorkspace();
    }
    return this.migrationPromise;
  }

  private async migrateLegacyWorkspace(): Promise<void> {
    const workspaceId = window.localStorage.getItem(LEGACY_WORKSPACE_KEY);
    if (!workspaceId) return;

    if (!LEGACY_WORKSPACE_PATTERN.test(workspaceId)) {
      window.localStorage.removeItem(LEGACY_WORKSPACE_KEY);
      return;
    }

    const response = await fetch("/api/migrate/legacy-workspace", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workspaceId }),
    });

    if (response.status === 409) {
      throw new Error(
        "Your previous LifeOS workspace needs manual migration review before it can be attached to this account.",
      );
    }
    if (!response.ok) {
      throw new Error(`LifeOS workspace migration failed with ${response.status}`);
    }

    window.localStorage.removeItem(LEGACY_WORKSPACE_KEY);
  }

  async getSnapshot(): Promise<LifeOSSnapshot> {
    await this.ensureLegacyMigrated();

    try {
      const response = await this.request();
      const snapshot = normalizeLifeOSSnapshot((await response.json()) as Partial<LifeOSSnapshot>);
      await writeCachedSnapshot(this.cacheKey, snapshot);
      return snapshot;
    } catch (error) {
      const cached = await readCachedSnapshot(this.cacheKey);
      if (cached) return normalizeLifeOSSnapshot(cached);
      throw error;
    }
  }

  async saveEvent(event: Event): Promise<void> {
    await this.save("event", event);
  }

  async saveTask(task: Task): Promise<void> {
    await this.save("task", task);
  }

  async saveRoutine(routine: Routine): Promise<void> {
    await this.save("routine", routine);
  }

  async delete(entityType: EntityType, id: string): Promise<void> {
    await this.request({
      method: "DELETE",
      body: JSON.stringify({ entityType, id }),
    });
    if (entityType === "event" || entityType === "task" || entityType === "routine") {
      await this.updateCache(entityType, id);
    }
  }

  private async save(entityType: CachedSchedulableType, entity: Event | Task | Routine): Promise<void> {
    await this.request({
      method: "PUT",
      body: JSON.stringify({ entityType, entity }),
    });
    await this.updateCache(entityType, entity.id, entity);
  }

  private async updateCache(
    entityType: CachedSchedulableType,
    id: string,
    entity?: Event | Task | Routine,
  ): Promise<void> {
    const snapshot = normalizeLifeOSSnapshot((await readCachedSnapshot(this.cacheKey)) ?? EMPTY_SNAPSHOT);
    const key = `${entityType}s` as "events" | "tasks" | "routines";
    const current = snapshot[key] as Array<Event | Task | Routine>;
    const next = entity
      ? [...current.filter((item) => item.id !== id), entity]
      : current.filter((item) => item.id !== id);

    await writeCachedSnapshot(this.cacheKey, { ...snapshot, [key]: next });
  }
}
