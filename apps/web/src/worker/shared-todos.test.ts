import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
vi.mock("./lifeos-user-with-calendar-feed", () => ({ LifeOSUserWithCalendarFeed: class { async fetch() { return new Response(null, { status: 404 }); } } }));
import { LifeOSUserWithSharedTodos } from "./lifeos-user-with-shared-todos";
import type { TodoSnapshot } from "../lib/storage/shared-todos";

function service(sockets: Pick<WebSocket, "send">[] = [], env = {} as CloudflareEnv) {
  const db = new DatabaseSync(":memory:");
  const storage = {
    sql: { exec(query: string, ...args: (string | number)[]) {
      if (!args.length && query.includes(";")) { db.exec(query); return []; }
      return db.prepare(query).all(...args);
    } },
    transactionSync<T>(run: () => T) {
      db.exec("BEGIN");
      try { const result = run(); db.exec("COMMIT"); return result; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  const worker = new LifeOSUserWithSharedTodos({ storage, getWebSockets: () => sockets } as unknown as DurableObjectState, env);
  const send = (id: string, taskId: string, kind: string, patch: unknown = {}) => worker.fetch(new Request("https://test/shared-todos", { method: "POST", body: JSON.stringify({ id, taskId, kind, patch }) }));
  const read = async () => (await worker.fetch(new Request("https://test/shared-todos"))).json() as Promise<TodoSnapshot>;
  return { send, read, worker };
}

describe("shared profile tasks", () => {
  it("recovers Josh's legacy list once, preserving current edits and deletion tombstones", async () => {
    const legacy = service();
    await legacy.send("legacy-a", "task-a", "create", { title: "Existing Josh task" });
    await legacy.send("legacy-b", "task-b", "create", { title: "Deleted Josh task" });
    await legacy.send("legacy-delete-b", "task-b", "delete");
    const fetchLegacy = vi.fn((url: string) => legacy.worker.fetch(new Request(url)));
    const target = service([], { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: fetchLegacy }) } } as unknown as CloudflareEnv);
    await target.send("current-a", "task-a", "create", { title: "Newer edit in profile" });
    const recover = () => target.worker.fetch(new Request("https://test/shared-todos", { headers: { "x-lifeos-import-josh-todos": "1" } }));
    await recover();
    expect((await target.read()).tasks[0].title).toBe("Newer edit in profile");
    await target.send("old-device-b", "task-b", "import", { title: "Stale deleted task" });
    expect((await target.read()).tasks.map(task => task.id)).toEqual(["task-a"]);
    await legacy.send("late-c", "task-c", "create", { title: "Legacy-only later task" });
    await recover();
    expect(fetchLegacy).toHaveBeenCalledOnce();
    expect((await target.read()).tasks).toHaveLength(1);
  });
  it("keeps other profile lists independent and retries a failed recovery without losing existing tasks", async () => {
    const legacy = service();
    await legacy.send("josh-a", "task-a", "create", { title: "Josh task" });
    const fetchLegacy = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockImplementation((url: string) => legacy.worker.fetch(new Request(url)));
    const target = service([], { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: fetchLegacy }) } } as unknown as CloudflareEnv);
    await target.send("current-b", "task-b", "create", { title: "Current task" });
    const recover = () => target.worker.fetch(new Request("https://test/shared-todos", { headers: { "x-lifeos-import-josh-todos": "1" } }));
    expect((await recover()).status).toBe(200);
    expect((await target.read()).tasks.map(task => task.title)).toEqual(["Current task"]);
    expect((await recover()).status).toBe(200);
    expect((await target.read()).tasks.map(task => task.title)).toEqual(["Current task", "Josh task"]);
    const joel = service();
    expect((await joel.read()).tasks).toEqual([]);
    expect(fetchLegacy).toHaveBeenCalledTimes(2);
  });
  it("preserves the longest supported task identifiers and original completion dates during recovery", async () => {
    const legacy = service();
    const id = "a".repeat(160);
    await legacy.send("legacy-long", id, "create", { title: "Completed existing task", completed: true });
    const original = (await legacy.read()).tasks[0];
    const target = service([], { LIFEOS_USERS: { idFromName: (name: string) => name, get: () => ({ fetch: (url: string) => legacy.worker.fetch(new Request(url)) }) } } as unknown as CloudflareEnv);
    await target.worker.fetch(new Request("https://test/shared-todos", { headers: { "x-lifeos-import-josh-todos": "1" } }));
    expect((await target.read()).tasks[0]).toEqual(original);
  });
  it("pushes the committed snapshot to every connected reader before the write returns", async () => {
    const first = { send: vi.fn() };
    const second = { send: vi.fn() };
    const api = service([first, second]);
    await api.send("a", "task-a", "create", { title: "Live task" });
    const committed = await api.read();
    expect(JSON.parse(first.send.mock.calls[0][0])).toEqual(committed);
    expect(JSON.parse(second.send.mock.calls[0][0])).toEqual(committed);
  });
  it("keeps delivering and saving when one reader disconnects", async () => {
    const disconnected = { send: () => { throw new Error("closed"); } };
    const reader = { send: vi.fn() };
    const api = service([disconnected, reader]);
    expect((await api.send("a", "task-a", "create", { title: "Live task" })).status).toBe(200);
    expect(reader.send).toHaveBeenCalledOnce();
    expect((await api.read()).tasks).toHaveLength(1);
  });
  it("combines two installations without whole-list overwrites", async () => {
    const api = service();
    await Promise.all([api.send("a", "task-a", "import", { title: "Math" }), api.send("b", "task-b", "import", { title: "Read" })]);
    expect((await api.read()).tasks.map((task: { title: string }) => task.title)).toEqual(["Math", "Read"]);
  });
  it("retries the same operation without duplicates or revision changes", async () => {
    const api = service();
    const first = await (await api.send("create-a", "task-a", "create", { title: "Math" })).json();
    const retry = await (await api.send("create-a", "task-a", "create", { title: "Math" })).json();
    expect(retry).toEqual(first);
  });
  it("preserves a title edit when another browser checks the task off", async () => {
    const api = service();
    await api.send("a", "task-a", "create", { title: "Math" });
    await api.send("b", "task-a", "update", { title: "Math homework" });
    await api.send("c", "task-a", "update", { completed: true });
    expect((await api.read()).tasks[0]).toMatchObject({ title: "Math homework", completed: true });
  });
  it("does not resurrect deleted tasks from an old device or late update", async () => {
    const api = service();
    await api.send("a", "task-a", "create", { title: "Math" });
    await api.send("b", "task-a", "delete");
    await api.send("c", "task-a", "import", { title: "Old math" });
    await api.send("d", "task-a", "update", { title: "Late edit" });
    expect((await api.read()).tasks).toEqual([]);
  });
  it("never overwrites shared edits with an older device import", async () => {
    const api = service();
    await api.send("a", "task-a", "create", { title: "Math" });
    await api.send("b", "task-a", "update", { title: "Revised math" });
    await api.send("c", "task-a", "import", { title: "Old math", completed: false });
    expect((await api.read()).tasks[0].title).toBe("Revised math");
  });
  it("rejects invalid task input without changing the list", async () => {
    const api = service();
    expect((await api.send("a", "task-a", "create", { title: " " })).status).toBe(400);
    expect((await api.read()).revision).toBe(0);
  });
});
