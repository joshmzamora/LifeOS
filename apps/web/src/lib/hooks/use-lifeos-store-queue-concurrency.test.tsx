// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EMPTY_SNAPSHOT } from "@lifeos/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const io = vi.hoisted(() => ({
  prune: vi.fn(), read: vi.fn(), readCache: vi.fn(), remote: vi.fn(),
  write: vi.fn(), writeCache: vi.fn(),
}));
vi.mock("@/lib/storage/indexed-db-snapshot-cache", () => ({
  pruneSyncedOfflineMutations: io.prune,
  readOfflineMutations: io.read,
  readCachedSnapshot: io.readCache,
  writeOfflineMutation: io.write,
  writeCachedSnapshot: io.writeCache,
}));
vi.mock("@/lib/storage/worker-repository", () => ({
  WorkerLifeOSRepository: class {
    lastReadSource = "worker";
    getSnapshot() { return io.remote(); }
  },
}));
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "test-workspace" }));
import { useLifeOSStore } from "./use-lifeos-store";

let root: Root;
let host: HTMLDivElement;
let originalOnline: PropertyDescriptor | undefined;
let deleteTask: ((id: string) => Promise<unknown>) | null = null;
let refresh: (() => Promise<unknown>) | null = null;
function Probe() {
  const store = useLifeOSStore();
  useEffect(() => {
    deleteTask = store.deleteTask;
    refresh = store.refresh;
    return () => { deleteTask = null; refresh = null; };
  }, [store.deleteTask, store.refresh]);
  return createElement("span", { "data-testid": "pending" }, store.pendingMutationCount);
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    queueMicrotask(() => cb(0)); return 1;
  });
  originalOnline = Object.getOwnPropertyDescriptor(navigator, "onLine");
  Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  io.prune.mockReset().mockResolvedValue(undefined);
  io.read.mockReset();
  io.readCache.mockReset().mockResolvedValue(null);
  io.remote.mockReset().mockResolvedValue(EMPTY_SNAPSHOT);
  io.write.mockReset().mockResolvedValue(undefined);
  io.writeCache.mockReset().mockResolvedValue(undefined);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  if (originalOnline) Object.defineProperty(navigator, "onLine", originalOnline);
  else Reflect.deleteProperty(navigator, "onLine");
  vi.unstubAllGlobals();
});

it("re-reads the queue after a durable write invalidates an in-flight startup read", async () => {
  const queue: unknown[] = [];
  let release!: () => void;
  io.read.mockImplementationOnce(() => {
    // Model an IDB getAll() that starts before a subsequent write transaction.
    const captured = [...queue];
    return new Promise(resolve => { release = () => resolve(captured); });
  }).mockImplementation(() => Promise.resolve([...queue]));
  io.write.mockImplementation(async record => { queue.push(record); });

  await act(async () => { root.render(createElement(Probe)); });
  expect(io.read).toHaveBeenCalledTimes(1);
  let write!: Promise<unknown>;
  await act(async () => { write = deleteTask!("missing-task"); });
  expect(queue).toHaveLength(1);
  // The mutation's own refresh is not allowed to reuse the older pending read.
  expect(io.read).toHaveBeenCalledTimes(2);
  expect(host.textContent).toBe("1");

  await act(async () => { release(); await write; });
  // The in-flight read's stale result must be rejected in favor of the newly
  // persisted queue. Both cached and remote startup callers see fresh data.
  expect(io.read).toHaveBeenCalledTimes(3);
  expect(host.textContent).toBe("1");

  await act(async () => { await refresh!(); });
  expect(io.read).toHaveBeenCalledTimes(4);
  expect(host.textContent).toBe("1");
});
