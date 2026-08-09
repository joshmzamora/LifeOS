import type {
  EntityType,
  Event,
  LifeOSRepository,
  LifeOSSnapshot,
  Routine,
  Task,
} from "@lifeos/core";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import type { SchedulePlan } from "@lifeos/scheduler";
import type { ExecutableEntityType } from "@/lib/execution";
import { addDays, startOfLocalDay, toDateInputValue } from "@/lib/dates/calendar";
import { readCachedSnapshot, writeCachedSnapshot } from "@/lib/storage/indexed-db-snapshot-cache";

const WORKSPACE_KEY = "lifeos.workspace";
const WORKSPACE_HEADER = "x-lifeos-workspace";

function getWorkspaceId(): string {
  const existing = window.localStorage.getItem(WORKSPACE_KEY);
  if (existing) return existing;

  const created = crypto.randomUUID();
  window.localStorage.setItem(WORKSPACE_KEY, created);
  return created;
}

export class WorkerLifeOSRepository implements LifeOSRepository {
  private workspaceId = getWorkspaceId();

  private async request(init?: RequestInit, operation?: string): Promise<Response> {
    const endpoint = operation ? `/api/data?operation=${encodeURIComponent(operation)}` : "/api/data";
    const response = await fetch(endpoint, {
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
      const detail = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(detail?.error ?? `LifeOS data request failed with ${response.status}`);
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

  async createDailyPlan(date: Date): Promise<SchedulePlan> {
    const start = startOfLocalDay(date);
    const end = addDays(start, 1);
    const response = await this.request({
      method: "POST",
      body: JSON.stringify({
        window: { start: start.toISOString(), end: end.toISOString() },
        localDate: toDateInputValue(start),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        planningInstant: new Date().toISOString(),
      }),
    });
    return (await response.json()) as SchedulePlan;
  }

  async updateExecution(
    entityType: ExecutableEntityType,
    id: string,
    action: "start" | "complete",
  ): Promise<Task | Routine> {
    const response = await this.request(
      {
        method: "POST",
        body: JSON.stringify({
          action,
          entityType,
          id,
          occurredAt: new Date().toISOString(),
        }),
      },
      "execution",
    );
    const entity = (await response.json()) as Task | Routine;
    await this.updateCache(entityType, id, entity);
    return entity;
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
