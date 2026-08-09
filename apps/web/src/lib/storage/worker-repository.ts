import type {
  EntityType,
  Event,
  LifeOSRepository,
  LifeOSSnapshot,
  Routine,
  Task,
} from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { readCachedSnapshot, writeCachedSnapshot } from "@/lib/storage/indexed-db-snapshot-cache";

const WORKSPACE_KEY = "lifeos.workspace";
export const WORKSPACE_HEADER = "x-lifeos-workspace";

export function getWorkspaceId(): string {
  const existing = window.localStorage.getItem(WORKSPACE_KEY);
  if (existing) return existing;

  const created = crypto.randomUUID();
  window.localStorage.setItem(WORKSPACE_KEY, created);
  return created;
}

export class WorkerLifeOSRepository implements LifeOSRepository {
  private workspaceId = getWorkspaceId();

  private async request(init?: RequestInit): Promise<Response> {
    const response = await fetch("/api/data", {
      ...init,
      cache: "no-store",
      signal: init?.signal ?? AbortSignal.timeout(4000),
      headers: {
        "content-type": "application/json",
        [WORKSPACE_HEADER]: this.workspaceId,
        ...init?.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`LifeOS data request failed with ${response.status}`);
    }
    return response;
  }

  async getSnapshot(): Promise<LifeOSSnapshot> {
    try {
      const response = await this.request();
      const snapshot = (await response.json()) as LifeOSSnapshot;
      await writeCachedSnapshot(this.workspaceId, snapshot);
      return snapshot;
    } catch (error) {
      const cached = await readCachedSnapshot(this.workspaceId);
      if (cached) return cached;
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
    await this.updateCache(entityType, id);
  }

  private async save(entityType: EntityType, entity: Event | Task | Routine): Promise<void> {
    await this.request({
      method: "PUT",
      body: JSON.stringify({ entityType, entity }),
    });
    await this.updateCache(entityType, entity.id, entity);
  }

  private async updateCache(
    entityType: EntityType,
    id: string,
    entity?: Event | Task | Routine,
  ): Promise<void> {
    const snapshot = (await readCachedSnapshot(this.workspaceId)) ?? EMPTY_SNAPSHOT;
    const key = `${entityType}s` as "events" | "tasks" | "routines";
    const current = snapshot[key] as Array<Event | Task | Routine>;
    const next = entity
      ? [...current.filter((item) => item.id !== id), entity]
      : current.filter((item) => item.id !== id);

    await writeCachedSnapshot(this.workspaceId, { ...snapshot, [key]: next });
  }
}
