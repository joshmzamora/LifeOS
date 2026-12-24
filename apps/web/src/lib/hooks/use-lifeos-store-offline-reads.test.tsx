// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EMPTY_SNAPSHOT, type LifeOSSnapshot } from "@lifeos/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createManualCommand } from "@/lib/commands/life-change-client";
import { createOfflineMutationRecord } from "@/lib/offline/offline-mutation-queue";

const storage = vi.hoisted(() => ({
  prune: vi.fn(),
  readQueue: vi.fn(),
  readCache: vi.fn(),
  remote: vi.fn(),
}));

vi.mock("@/lib/storage/indexed-db-snapshot-cache", () => ({
  pruneSyncedOfflineMutations: storage.prune,
  readOfflineMutations: storage.readQueue,
  readCachedSnapshot: storage.readCache,
}));
vi.mock("@/lib/storage/worker-repository", () => ({
  WorkerLifeOSRepository: class {
    lastReadSource = "remote";
    getSnapshot() { return storage.remote(); }
  },
}));
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "test-workspace" }));

import { useLifeOSStore } from "./use-lifeos-store";

let root: Root;
let host: HTMLDivElement;
let refreshStore: (() => Promise<unknown>) | null = null;
let shown: LifeOSSnapshot = EMPTY_SNAPSHOT;

function Probe() {
  const { data, refresh } = useLifeOSStore();
  useEffect(() => { shown = data; }, [data]);
  useEffect(() => {
    refreshStore = refresh;
    return () => { refreshStore = null; };
  }, [refresh]);
  return null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    queueMicrotask(() => callback(0));
    return 1;
  });
  storage.prune.mockReset().mockResolvedValue(undefined);
  storage.readQueue.mockReset().mockResolvedValue([]);
  storage.readCache.mockReset().mockResolvedValue(null);
  storage.remote.mockReset().mockResolvedValue(EMPTY_SNAPSHOT);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  refreshStore = null;
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  refreshStore = null;
  vi.unstubAllGlobals();
});

describe("offline queue startup reads", () => {
  it("shares a pending IndexedDB queue scan between cached and remote startup paths", async () => {
    let finishPrune!: () => void;
    storage.prune.mockImplementationOnce(() => new Promise<void>(resolve => { finishPrune = resolve; }));

    await act(async () => { root.render(createElement(Probe)); });
    expect(storage.remote).toHaveBeenCalledTimes(1);
    expect(storage.prune).toHaveBeenCalledTimes(1);
    expect(storage.readQueue).not.toHaveBeenCalled();

    await act(async () => { finishPrune(); });
    expect(storage.prune).toHaveBeenCalledTimes(1);
    expect(storage.readQueue).toHaveBeenCalledTimes(1);
  });

  it("re-reads when the remote snapshot arrives after the first queue read settles", async () => {
    let finishRemote!: () => void;
    storage.remote.mockImplementationOnce(() => new Promise(resolve => {
      finishRemote = () => resolve(EMPTY_SNAPSHOT);
    }));

    await act(async () => { root.render(createElement(Probe)); });
    expect(storage.prune).toHaveBeenCalledTimes(1);
    expect(storage.readQueue).toHaveBeenCalledTimes(1);

    await act(async () => { finishRemote(); });
    expect(storage.prune).toHaveBeenCalledTimes(2);
    expect(storage.readQueue).toHaveBeenCalledTimes(2);
  });

  it.each(["before", "after"])("never puts the saved copy back over the Worker's answer when the queue read ends %s it", async (order) => {
    const task = {
      id: "towels", title: "Towels", completed: false, priority: "normal" as const, schedulingType: "flexible" as const,
      createdAt: "2026-12-24T12:00:00Z", updatedAt: "2026-12-24T12:00:00Z",
    };
    // Pod closed after the Worker saved the check but before this device heard back.
    storage.readCache.mockResolvedValue({ ...EMPTY_SNAPSHOT, tasks: [task] });
    let answer!: () => void;
    storage.remote.mockImplementationOnce(() => new Promise((resolve) => {
      answer = () => resolve({ ...EMPTY_SNAPSHOT, tasks: [{ ...task, completed: true }] });
    }));
    // Both startup paths wait for this one read, so they go on at the same moment.
    let finishQueue!: () => void;
    storage.readQueue.mockImplementationOnce(() => new Promise((resolve) => { finishQueue = () => resolve([]); }));

    await act(async () => { root.render(createElement(Probe)); });
    const steps = order === "before" ? [finishQueue, answer] : [answer, finishQueue];
    for (const [index, step] of steps.entries()) {
      await act(async () => step());
      if (order === "before" && index === 0) expect(shown.tasks[0]?.completed).toBe(false);
    }
    expect(shown.tasks[0]?.completed).toBe(true);
  });

  it("reads new offline edits after the startup load settles and projects them over fresh server state", async () => {
    const task = {
      id: "queued-task", title: "Needs completion", completed: false,
      priority: "normal" as const, schedulingType: "flexible" as const,
      createdAt: "2026-11-30T12:00:00Z", updatedAt: "2026-11-30T12:00:00Z",
    };
    const snapshot = { ...EMPTY_SNAPSHOT, tasks: [task] };
    storage.remote.mockResolvedValue(snapshot);
    await act(async () => { root.render(createElement(Probe)); });
    expect(storage.readQueue).toHaveBeenCalledTimes(1);

    const command = createManualCommand(
      { kind: "set_task_status", taskId: task.id, status: "completed" },
      "Complete task", { id: "queued-1", receivedAt: "2026-11-30T12:01:00Z" },
    );
    storage.readQueue.mockResolvedValue([createOfflineMutationRecord("test-workspace", command, snapshot)]);
    let result: LifeOSSnapshot | undefined;
    await act(async () => { result = await refreshStore?.() as LifeOSSnapshot | undefined; });
    expect(storage.prune).toHaveBeenCalledTimes(2);
    expect(storage.readQueue).toHaveBeenCalledTimes(2);
    expect(result?.tasks[0]?.completed).toBe(true);
    expect(result?.tasks[0]?.completedAt).toBe(command.receivedAt);
  });
});
