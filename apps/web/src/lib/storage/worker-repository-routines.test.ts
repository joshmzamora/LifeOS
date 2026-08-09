import type { LifeOSSnapshot, Routine } from "@lifeos/core";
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

function routine(): Routine {
  return {
    id: "routine-1",
    title: "Morning reset",
    active: true,
    daysOfWeek: [1, 2, 3, 4, 5],
    preferredWindow: { start: "07:00", end: "08:00" },
    estimatedMinutes: 30,
    schedulingType: "fixed",
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    source: { kind: "manual" },
  };
}

describe("WorkerLifeOSRepository routine persistence", () => {
  beforeEach(() => {
    cacheState.snapshot = null;
    vi.unstubAllGlobals();
  });

  it("persists a routine across a fresh repository instance and deletes it durably", async () => {
    let serverSnapshot = emptySnapshot();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return Response.json(serverSnapshot);

      const payload = JSON.parse(String(init?.body)) as {
        entityType: "routine";
        id?: string;
        entity?: Routine;
      };
      if (method === "PUT" && payload.entity) {
        serverSnapshot = {
          ...serverSnapshot,
          routines: [
            ...serverSnapshot.routines.filter((item) => item.id !== payload.entity!.id),
            payload.entity,
          ],
        };
        return new Response(null, { status: 204 });
      }
      if (method === "DELETE" && payload.id) {
        serverSnapshot = {
          ...serverSnapshot,
          routines: serverSnapshot.routines.filter((item) => item.id !== payload.id),
        };
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 400 });
    });
    vi.stubGlobal("fetch", fetcher);

    const firstClient = new WorkerLifeOSRepository();
    await firstClient.saveRoutine(routine());

    const reloadedClient = new WorkerLifeOSRepository();
    const afterReload = await reloadedClient.getSnapshot();
    expect(afterReload.routines).toEqual([routine()]);

    await reloadedClient.delete("routine", "routine-1");

    const afterDeleteReload = await new WorkerLifeOSRepository().getSnapshot();
    expect(afterDeleteReload.routines).toEqual([]);
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true);
    expect(fetcher.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
  });
});
