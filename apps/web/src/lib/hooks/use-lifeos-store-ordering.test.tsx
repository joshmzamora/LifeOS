// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EMPTY_SNAPSHOT, type LifeOSSnapshot, type Routine } from "@lifeos/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppliedChangeSet, LifeOSCommand } from "@lifeos/commands";
import type { OfflineMutationRecord } from "@/lib/offline/offline-mutation-queue";

const io = vi.hoisted(() => ({ queue: new Map<string, unknown>(), remote: vi.fn(), propose: vi.fn(), apply: vi.fn() }));
vi.mock("@/lib/storage/indexed-db-snapshot-cache", () => ({
  pruneSyncedOfflineMutations: async () => undefined,
  readOfflineMutations: async () => [...io.queue.values()],
  readCachedSnapshot: async () => null,
  writeOfflineMutation: async (record: { id: string }) => { io.queue.set(record.id, record); },
  writeCachedSnapshot: async () => undefined,
  removeOfflineMutation: async (id: string) => { io.queue.delete(id); },
  removeFailedOfflineMutations: async () => {
    for (const [id, item] of io.queue) if ((item as { status: string }).status === "failed") io.queue.delete(id);
  },
}));
vi.mock("@/lib/storage/worker-repository", () => ({
  WorkerLifeOSRepository: class {
    lastReadSource = "worker";
    getSnapshot() { return io.remote(); }
  },
}));
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "test-workspace", WORKSPACE_HEADER: "x" }));
vi.mock("@/lib/commands/life-change-client", async (original) => ({
  ...await original<typeof import("@/lib/commands/life-change-client")>(),
  requestLifeChangeProposal: io.propose,
  requestApplyLifeChangeProposal: io.apply,
}));
import { LifeChangeRequestError } from "@/lib/commands/life-change-client";
import {
  applyLifeChangeProposal, createLifeChangeProposal, ProposalRequestError,
  type LifeChangeProposalStore, type StoredLifeChangeProposal,
} from "@/server/life-change-proposals";
import { useLifeOSStore } from "./use-lifeos-store";

const routine: Routine = {
  id: "gym", title: "Gym", active: true, daysOfWeek: [1], estimatedMinutes: 60,
  preferredWindow: { start: "17:00", end: "19:00" }, schedulingType: "flexible",
  createdAt: "2026-12-01T12:00:00.000Z", updatedAt: "2026-12-01T12:00:00.000Z",
};
/** The real proposal code over an in-memory workspace, so "newer" means what the server says it means. */
let server: LifeOSSnapshot;
let revision = 0;
const proposals = new Map<string, StoredLifeChangeProposal>();
const changeSets = new Map<string, AppliedChangeSet>();
const workspace: LifeChangeProposalStore = {
  getSnapshot: () => structuredClone(server),
  getWorkspaceRevision: () => revision,
  getLifeChangeProposal: (id) => proposals.get(id),
  saveLifeChangeProposal: (record) => { proposals.set(record.proposal.id, record); },
  getChangeSet: (id) => changeSets.get(id),
  commitLifeChangeProposal: (record, changeSet) => {
    for (const { entityType, entityId, after } of changeSet.changes) {
      if (entityType !== "routine") continue;
      server = { ...server, routines: [...server.routines.filter((item) => item.id !== entityId), ...(after ? [after as Routine] : [])] };
    }
    proposals.set(record.proposal.id, record);
    changeSets.set(changeSet.id, changeSet);
    revision = changeSet.revisionAfter;
    return true;
  },
  commitUndo: () => undefined,
};
/** What the client sees when the server refuses. */
const asClientError = (error: unknown): never => {
  if (error instanceof ProposalRequestError) throw new LifeChangeRequestError(error.message, error.code, error.status);
  throw error;
};
let store: ReturnType<typeof useLifeOSStore>;
let root: Root;
let host: HTMLDivElement;

function Probe() {
  const current = useLifeOSStore({ refreshVisibleCalendar: true });
  useEffect(() => { store = current; });
  return createElement("span", null, `${current.data.routines[0]?.active} ${current.pendingMutationCount}`);
}
const setOnline = (value: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, value });

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => { queueMicrotask(() => run(0)); return 1; });
  io.queue.clear();
  proposals.clear();
  changeSets.clear();
  revision = 0;
  server = { ...EMPTY_SNAPSHOT, routines: [routine] };
  io.remote.mockReset().mockImplementation(async () => structuredClone(server));
  io.propose.mockReset().mockImplementation(async (command: LifeOSCommand) =>
    (await createLifeChangeProposal({ command }, workspace).catch(asClientError)).proposal);
  io.apply.mockReset().mockImplementation((id: string) => applyLifeChangeProposal(id, workspace).catch(asClientError));
  setOnline(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(Probe)); });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  Reflect.deleteProperty(navigator, "onLine");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("shows a change even when an older refresh was still in flight", async () => {
  let release!: () => void;
  const before = structuredClone(server);
  io.remote.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(before); }));
  let background!: Promise<unknown>;
  await act(async () => { background = store.refresh(); });

  let change!: Promise<unknown>;
  await act(async () => { change = store.setRoutineActive("gym", false); });
  await act(async () => { release(); await Promise.all([background, change]); });
  expect(host.textContent).toBe("false 0");
});

it("applies a later change after the ones still waiting to sync", async () => {
  // The connection drops for one request, so pausing is saved on the device.
  io.propose.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await act(async () => { await store.setRoutineActive("gym", false); });
  expect(host.textContent).toBe("false 1");

  await act(async () => { await store.setRoutineActive("gym", true); });
  await act(async () => { await store.syncOfflineMutations(); });
  expect(server.routines[0].active).toBe(true);
  expect(host.textContent).toBe("true 0");
  expect([...io.queue.values()].every((item) => (item as OfflineMutationRecord).status === "synced")).toBe(true);
});

it("does not replace a change shared by another screen with an older read", async () => {
  let release!: () => void;
  const before = structuredClone(server);
  io.remote.mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve(before); }));
  let background!: Promise<unknown>;
  await act(async () => { background = store.refresh(); });
  server = { ...server, routines: [{ ...routine, active: false }] };
  await act(async () => {
    window.dispatchEvent(new CustomEvent("lifeos:workspace-snapshot-change", {
      detail: { source: {}, snapshot: structuredClone(server), connection: "online" },
    }));
  });
  await act(async () => { release(); await background; });
  expect(host.textContent).toBe("false 0");
});

it("retries a waiting change while the app stays open", async () => {
  await act(async () => root.unmount());
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  root = createRoot(host);
  await act(async () => { root.render(createElement(Probe)); });
  io.propose.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await act(async () => { await store.setRoutineActive("gym", false); });
  expect(server.routines[0].active).toBe(true);

  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(server.routines[0].active).toBe(false);
  expect(host.textContent).toBe("false 0");
});

const clash = () => new LifeChangeRequestError("Your LifeOS workspace changed after this preview.", "stale_proposal", 409);

it("sends an offline change again when another edit was saved in between", async () => {
  setOnline(false);
  await act(async () => { await store.setRoutineActive("gym", false); });
  setOnline(true);
  io.apply.mockRejectedValueOnce(clash());
  await act(async () => { await store.syncOfflineMutations(); });
  expect(server.routines[0].active).toBe(false);
  expect(store.failedMutationCount).toBe(0);
  expect(host.textContent).toBe("false 0");
});

it("keeps an offline change waiting, not failed, while other edits keep clashing", async () => {
  setOnline(false);
  await act(async () => { await store.setRoutineActive("gym", false); });
  setOnline(true);
  for (let attempt = 0; attempt < 3; attempt += 1) io.apply.mockRejectedValueOnce(clash());
  await act(async () => { await store.syncOfflineMutations(); });
  expect(store.failedMutationCount).toBe(0);
  expect(host.textContent).toBe("false 1");
  await act(async () => { await store.syncOfflineMutations(); });
  expect(server.routines[0].active).toBe(false);
});

it("reports a rejected offline change until Retry saves it", async () => {
  setOnline(false);
  await act(async () => { await store.setRoutineActive("gym", false); });
  setOnline(true);
  io.propose.mockRejectedValueOnce(new LifeChangeRequestError("Rejected", "invalid_command", 400));
  await act(async () => { await store.syncOfflineMutations(); });
  expect(store.failedMutationCount).toBe(1);
  expect(host.textContent).toBe("true 0");
  await act(async () => { await store.retryFailedOfflineMutations(); });
  expect(store.failedMutationCount).toBe(0);
  expect(host.textContent).toBe("false 0");
});

const rejection = () => new LifeChangeRequestError("Rejected", "invalid_command", 400);
/** Pauses the routine offline and has the server reject it on reconnect. */
async function rejectOfflinePause() {
  setOnline(false);
  await act(async () => { await store.setRoutineActive("gym", false); });
  setOnline(true);
  io.propose.mockRejectedValueOnce(rejection());
  await act(async () => { await store.syncOfflineMutations(); });
  expect(store.failedMutationCount).toBe(1);
}
const later = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
/** Runs `during` after Retry has checked the server and sent the change, but before it is applied. */
async function retryWhile(during: () => Promise<unknown> | void) {
  io.apply.mockImplementationOnce(async (id: string) => {
    await during();
    return applyLifeChangeProposal(id, workspace).catch(asClientError);
  });
  await act(async () => { await store.retryFailedOfflineMutations(); });
}

it("does not let Retry undo a newer change that was queued behind it", async () => {
  setOnline(false);
  await act(async () => { await store.setRoutineActive("gym", false); });
  await later();
  await act(async () => { await store.setRoutineActive("gym", true); });
  setOnline(true);
  io.propose.mockRejectedValueOnce(rejection());
  await act(async () => { await store.syncOfflineMutations(); });
  expect(store.failedMutationCount).toBe(1);
  await act(async () => { await store.retryFailedOfflineMutations(); });
  expect(server.routines[0].active).toBe(true);
  expect(store.failedMutationCount).toBe(0);
});

it("does not let Retry undo a newer change made after the rejection", async () => {
  await rejectOfflinePause();
  await later();
  await act(async () => { await store.setRoutineActive("gym", false); });
  await later();
  await act(async () => { await store.setRoutineActive("gym", true); });
  await act(async () => { await store.retryFailedOfflineMutations(); });
  expect(server.routines[0].active).toBe(true);
  expect(store.failedMutationCount).toBe(0);
});

it("sends a rejected change only from Retry, even after Retry loses the connection", async () => {
  await rejectOfflinePause();
  io.propose.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await act(async () => { await store.retryFailedOfflineMutations(); });
  expect(store.failedMutationCount).toBe(1);
  await act(async () => { await store.syncOfflineMutations(); });
  expect(server.routines[0].active).toBe(true);
  await act(async () => { await store.retryFailedOfflineMutations(); });
  expect(server.routines[0].active).toBe(false);
});

it("keeps later work on screen when a rejected change is discarded offline", async () => {
  await rejectOfflinePause();
  server = { ...server, routines: [{ ...routine, title: "Gym with Joel" }] };
  await act(async () => { await store.refresh(); });
  setOnline(false);
  await act(async () => { await store.discardFailedOfflineMutations(); });
  expect(store.data.routines[0].title).toBe("Gym with Joel");
  expect(store.failedMutationCount).toBe(0);
});

it("counts an offline delete as done when another device already deleted it", async () => {
  setOnline(false);
  await act(async () => { await store.deleteRoutine("gym"); });
  setOnline(true);
  server = { ...server, routines: [] };
  await act(async () => { await store.syncOfflineMutations(); });
  expect(store.failedMutationCount).toBe(0);
  expect(io.queue.size).toBe(0);
});

it("shows a change that failed in another screen's store as soon as that screen reports", async () => {
  await rejectOfflinePause();
  const record = [...io.queue.values()][0] as OfflineMutationRecord;
  io.queue.set("other", { ...record, id: "other" });
  await act(async () => {
    window.dispatchEvent(new CustomEvent("lifeos:workspace-snapshot-change", { detail: { source: {}, snapshot: structuredClone(server), connection: "online" } }));
  });
  expect(store.failedMutationCount).toBe(2);
});

it("does not let Retry undo an edit another device saves while Retry is sending", async () => {
  await rejectOfflinePause();
  await later();
  await retryWhile(() => {
    server = { ...server, routines: [{ ...routine, title: "Gym with Joel", updatedAt: new Date().toISOString() }] };
    revision += 1;
  });
  expect(server.routines[0]).toMatchObject({ title: "Gym with Joel", active: true });
  expect(store.failedMutationCount).toBe(0);
});

it("applies taps made during Retry after it", async () => {
  await rejectOfflinePause();
  await later();
  let taps!: Promise<unknown>;
  await retryWhile(() => { taps = store.setRoutineActive("gym", true); });
  await act(async () => { await taps; });
  expect(server.routines[0].active).toBe(true);
  expect(host.textContent).toBe("true 0");
});
