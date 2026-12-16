import { afterEach, beforeEach, expect, it, vi } from "vitest";

const idb = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("idb", () => ({ openDB: idb.open }));
vi.mock("@/lib/storage/workspace", () => ({ getWorkspaceId: () => "reconnect", WORKSPACE_HEADER: "x-lifeos-workspace" }));

const pending = {
  id: "reconnect:gym", workspaceId: "reconnect", namespace: "gym", payload: { saved: true },
  fingerprint: '{"saved":true}', revision: 1, dirty: true,
};
/** A connection that fails every call once the browser has closed it. */
const connection = () => {
  let lost = false;
  const read = async () => {
    if (lost) throw new DOMException("The database connection is closing.", "InvalidStateError");
    return pending;
  };
  return {
    lose: () => { lost = true; },
    db: { get: read, put: async () => undefined, transaction: () => ({ store: { get: read, put: async () => undefined }, done: Promise.resolve() }) },
  };
};

beforeEach(() => {
  vi.resetModules();
  idb.open.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ namespace: "gym", payload: pending.payload, revision: 2, updatedAt: "2026-12-01T00:00:00Z" })));
});
afterEach(() => vi.unstubAllGlobals());

it("syncs again after iOS closes the database of a suspended app", async () => {
  const first = connection();
  idb.open.mockResolvedValueOnce(first.db).mockResolvedValue(connection().db);
  const { flushPersonalState } = await import("./personal-state-client");
  expect(await flushPersonalState("gym")).toBe("cloud");

  first.lose();
  (idb.open.mock.calls[0][2] as { terminated?: () => void }).terminated?.();
  expect(await flushPersonalState("gym")).toBe("cloud");
});

it("opens the database again after one failed attempt", async () => {
  idb.open.mockRejectedValueOnce(new DOMException("Connection to Indexed Database server lost.", "UnknownError"))
    .mockResolvedValue(connection().db);
  const { flushPersonalState } = await import("./personal-state-client");
  await expect(flushPersonalState("gym")).rejects.toThrow("Connection to Indexed Database server lost");
  expect(await flushPersonalState("gym")).toBe("cloud");
});
