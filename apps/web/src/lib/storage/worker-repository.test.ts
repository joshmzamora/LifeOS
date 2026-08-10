import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { WorkerLifeOSRepository } from "./worker-repository";

describe("WorkerLifeOSRepository", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the native browser fetch receiver when no test fetcher is supplied", async () => {
    vi.stubGlobal("fetch", function (this: typeof globalThis) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(new Response(JSON.stringify(EMPTY_SNAPSHOT), {
        status: 200,
        headers: { "content-type": "application/json" },
      }));
    });
    const repository = new WorkerLifeOSRepository({
      workspaceId: "workspace_test",
      writeCache: vi.fn(async () => undefined),
    });

    await expect(repository.getSnapshot()).resolves.toEqual(EMPTY_SNAPSHOT);
    expect(repository.lastReadSource).toBe("worker");
  });

  it("keeps authoritative reads usable when IndexedDB is denied", async () => {
    const repository = new WorkerLifeOSRepository({
      workspaceId: "workspace_test",
      fetcher: vi.fn(async () => new Response(JSON.stringify(EMPTY_SNAPSHOT), {
        status: 200,
        headers: { "content-type": "application/json" },
      })),
      writeCache: vi.fn(async () => { throw new Error("IndexedDB denied"); }),
    });

    await expect(repository.getSnapshot()).resolves.toEqual(EMPTY_SNAPSHOT);
    expect(repository.lastReadSource).toBe("worker");
  });

  it("labels a last-known snapshot when the Worker is offline", async () => {
    const repository = new WorkerLifeOSRepository({
      workspaceId: "workspace_test",
      fetcher: vi.fn(async () => { throw new Error("offline"); }),
      readCache: vi.fn(async () => EMPTY_SNAPSHOT),
    });

    await expect(repository.getSnapshot()).resolves.toEqual(EMPTY_SNAPSHOT);
    expect(repository.lastReadSource).toBe("cache");
  });

  it("does not disguise a total connection failure as an empty workspace", async () => {
    const repository = new WorkerLifeOSRepository({
      workspaceId: "workspace_test",
      fetcher: vi.fn(async () => { throw new Error("worker unavailable"); }),
      readCache: vi.fn(async () => null),
    });

    await expect(repository.getSnapshot()).rejects.toThrow("worker unavailable");
    expect(repository.lastReadSource).toBeNull();
  });
});
