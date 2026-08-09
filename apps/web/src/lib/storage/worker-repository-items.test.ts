import type { EntityType, Event, LifeOSSnapshot, Routine, Task } from "@lifeos/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const WORKSPACE_ID = "workspace_12345678901234567890";
const cacheState = vi.hoisted(() => ({ snapshot: null as LifeOSSnapshot | null }));

vi.mock("./workspace", () => ({
  WORKSPACE_HEADER: "x-lifeos-workspace",
  getWorkspaceId: () => WORKSPACE_ID,
}));

vi.mock("./indexed-db-snapshot-cache", () => ({
  readCachedSnapshot: vi.fn(async () => cacheState.snapshot),
  writeCachedSnapshot: vi.fn(async (_workspaceId: string, snapshot: LifeOSSnapshot) => {
    cacheState.snapshot = snapshot;
  }),
}));

import { WorkerLifeOSRepository } from "./worker-repository";

const CREATED_AT = "2026-08-09T18:00:00.000Z";

function emptySnapshot(): LifeOSSnapshot {
  return { events: [], tasks: [], routines: [], schemaVersion: 1 };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Class",
    start: "2026-08-10T09:00:00.000Z",
    end: "2026-08-10T10:00:00.000Z",
    category: "Class",
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Write brief",
    estimatedMinutes: 60,
    priority: "high",
    schedulingType: "flexible",
    completed: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function replaceEntity(
  snapshot: LifeOSSnapshot,
  entityType: EntityType,
  entity: Event | Task | Routine,
): LifeOSSnapshot {
  const key = `${entityType}s` as "events" | "tasks" | "routines";
  const current = snapshot[key] as Array<Event | Task | Routine>;
  return {
    ...snapshot,
    [key]: [...current.filter((item) => item.id !== entity.id), entity],
  } as LifeOSSnapshot;
}

function removeEntity(snapshot: LifeOSSnapshot, entityType: EntityType, id: string): LifeOSSnapshot {
  const key = `${entityType}s` as "events" | "tasks" | "routines";
  const current = snapshot[key] as Array<Event | Task | Routine>;
  return { ...snapshot, [key]: current.filter((item) => item.id !== id) } as LifeOSSnapshot;
}

describe("WorkerLifeOSRepository task and event persistence", () => {
  beforeEach(() => {
    cacheState.snapshot = null;
    vi.unstubAllGlobals();
  });

  it("persists task/event edits across fresh repository instances and deletes them durably", async () => {
    let serverSnapshot = emptySnapshot();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return Response.json(serverSnapshot);

      const payload = JSON.parse(String(init?.body)) as {
        entityType: EntityType;
        id?: string;
        entity?: Event | Task | Routine;
      };
      if (method === "PUT" && payload.entity) {
        serverSnapshot = replaceEntity(serverSnapshot, payload.entityType, payload.entity);
        return new Response(null, { status: 204 });
      }
      if (method === "DELETE" && payload.id) {
        serverSnapshot = removeEntity(serverSnapshot, payload.entityType, payload.id);
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 400 });
    });
    vi.stubGlobal("fetch", fetcher);

    const first = new WorkerLifeOSRepository();
    await first.saveEvent(event());
    await first.saveTask(task());

    const editor = new WorkerLifeOSRepository();
    const editedEvent = event({
      title: "Advanced class",
      start: "2026-08-10T10:00:00.000Z",
      end: "2026-08-10T11:30:00.000Z",
      recurrence: { frequency: "weekly", interval: 1, daysOfWeek: [1] },
      updatedAt: "2026-08-09T19:00:00.000Z",
    });
    const editedTask = task({
      title: "Write final brief",
      estimatedMinutes: 90,
      priority: "normal",
      due: "2026-08-11T17:00:00.000Z",
      completed: true,
      updatedAt: "2026-08-09T19:00:00.000Z",
    });
    await editor.saveEvent(editedEvent);
    await editor.saveTask(editedTask);

    const afterReload = await new WorkerLifeOSRepository().getSnapshot();
    expect(afterReload.events).toEqual([editedEvent]);
    expect(afterReload.tasks).toEqual([editedTask]);

    await editor.delete("event", editedEvent.id);
    await editor.delete("task", editedTask.id);

    const afterDeleteReload = await new WorkerLifeOSRepository().getSnapshot();
    expect(afterDeleteReload.events).toEqual([]);
    expect(afterDeleteReload.tasks).toEqual([]);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "PUT")).toHaveLength(4);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(2);
  });
});
